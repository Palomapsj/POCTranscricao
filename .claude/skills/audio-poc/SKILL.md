---
name: audio-poc
description: Instala, sobe, testa e diagnostica a PoC de auditoria de segurança alimentar por áudio deste projeto (faster-whisper + Claude Haiku ou Ollama/Qwen; cada áudio classifica um item do questionário Accor/SULTS como Não conforme, Parcial, Conforme ou Não se aplica, e gera a nota da auditoria). Use quando o usuário pedir para configurar, rodar, subir, testar, avaliar, gerar relatório ou desligar a PoC; para processar um áudio de auditoria; para ajustar itens/critérios do questionário; ou quando algo da PoC der erro.
---

# PoC de auditoria por áudio

O auditor grava **um áudio por item** do questionário *Relatório de Auditoria em Segurança Alimentar, Rede
Accor*. O **faster-whisper** (`large-v3-turbo`, CPU, local) transcreve, e um LLM classifica o item como
`nao_conforme`, `parcial`, `conforme` ou `nao_se_aplica`, escrevendo o comentário. Vários áudios formam uma
**auditoria**, e o comando `relatorio` calcula a nota.

- **Questionário:** `data/perguntas.json`, com 123 itens pontuáveis (seções 1 a 21) e 7.800 pontos. Cada item
  tem `id`, `secao`, `texto`, `pontos` (as chaves presentes dizem quais opções existem; sem `parcial` = não há
  Parcial), `nao_se_aplica` (false = não permite NA) e, opcionalmente, `criterio`. A seção 22 (Plastic Free,
  sem pontos) ficou de fora.
- **Nota:** pontos obtidos ÷ pontos possíveis dos itens avaliados. **NA sai do total.** Itens sem áudio não
  entram. Se um item tiver mais de um áudio, vale o último.
- **Modos:** com `--pergunta <id>` o item é informado e a IA só decide o status. Sem `--pergunta`, a IA
  identifica o item entre os 123.
- **Revisão humana** (`revisar: true`): confiança abaixo de 0,6, status não permitido para o item, ou áudio
  que não corresponde a nenhum item.
- **Classificadores:** `ollama` (Qwen3 8B, local, sem chave) e `claude` (Haiku 5.5, precisa de
  `ANTHROPIC_API_KEY`, ~US$ 0,001 a 0,003 por áudio).

Arquivos principais: `worker/app/` (`classify.py`, `pontuacao.py`, `perguntas.py`, `enqueue.py`,
`evaluate.py`, `worker.py`, `transcribe.py`), `data/amostras/` (8 narrações + gabarito). O README.md tem o
detalhamento para humanos.

## Regras

- **Nunca peça a chave da Anthropic no chat e nunca exiba o conteúdo do `.env`.** Peça ao usuário para colar
  a chave ele mesmo. Para checar se ela existe sem expor o valor, use `grep -c '^ANTHROPIC_API_KEY=sk-' .env`
  (retorna 1 ou 0).
- Áudios e relatórios podem ter dados do cliente: não copie o conteúdo deles para fora da máquina e não faça
  commit de `data/audios/`, `data/cache/`, `data/resultados/`, `data/esperado.csv` nem `.env` (estão no `.gitignore`).
- Antes de downloads grandes (imagem + Whisper ~2 GB; modelo do Ollama ~5 GB), avise o tamanho.
- Ao rodar `docker compose run` a partir do Claude Code, use `-T` (não há TTY).
- Rode os comandos na raiz do projeto (onde está o `docker-compose.yml`).
- Responda em português, com passos curtos. Explique o resultado (item, status, pontos, comentário), não só o JSON.

## 1. Verificar pré-requisitos

1. `docker info` precisa responder. Se der erro de conexão, o Docker Desktop está fechado: peça para abrir
   (ou abra você, se souber o caminho) e espere. Se não estiver instalado, oriente a instalar (docker.com) e pare.
2. Memória do Docker: `docker info --format '{{.MemTotal}}'`. Com menos de ~8 GB, use só o `claude`. Com
   12 GB ou mais, os dois cabem. Para aumentar: Docker Desktop → Settings → Resources.
3. Disco livre: ~10 GB.

## 2. Configurar

1. Se não existir `.env`, copie `.env.example` para `.env`.
2. Pergunte qual classificador o usuário quer testar:
   - **Claude**: ele cria a chave em console.anthropic.com → Settings → API Keys (com crédito em Billing) e
     cola no `.env` em `ANTHROPIC_API_KEY=`. Sugira um limite de gasto mensal no console.
   - **Só local**: troque `CLASSIFICADOR_PADRAO=claude` para `CLASSIFICADOR_PADRAO=ollama` no `.env`.
   - **Os dois** (recomendado para comparar): faça as duas coisas.

## 3. Subir

```bash
docker compose up -d --build
docker compose ps                                     # postgres, ollama e worker "running"
docker compose exec -T ollama ollama pull qwen3:8b    # só para o classificador ollama (~5 GB)
```

## 4. Teste de fumaça (amostras)

```bash
cp data/amostras/*.wav data/audios/
[ -f data/esperado.csv ] || cp data/amostras/esperado.csv data/esperado.csv
docker compose run --rm -T worker python -m app.evaluate --classificadores ollama --modo ambos   # e/ou claude
```

Se o `data/esperado.csv` existente não tiver as colunas `arquivo;pergunta;status` (formato antigo), avise o
usuário e, com o ok dele, substitua pelo das amostras.

**Resultado esperado:** `OK` nos 8 áudios nos dois modos (item e status 100%). As amostras cobrem os 4 status,
itens sem Parcial, o item "ao contrário" 7.7 e um NA.

Tempos de referência em CPU: transcrição em ~3 a 7 s por áudio (na primeira vez, o Whisper baixa ~1,6 GB).
Ollama em ~15 s com o item informado, ou ~25 s identificando (o primeiro áudio no modo identificar leva ~2 a
3 min para carregar o questionário no cache). Claude em ~2 s.

## 5. Processar áudios de uma auditoria

1. O usuário copia o áudio (wav, mp3, m4a, ogg, opus, webm, flac) para `data/audios/`, de preferência com um
   nome sem espaços nem acentos. Confira com `ls data/audios`.
2. Enfileire (use um nome de auditoria curto, sem espaços, ex.: `hotel-centro-2026-11`):

```bash
docker compose run --rm -T worker python -m app.enqueue add <arquivo> --auditoria <nome> [--pergunta <id>] --classificador <ollama|claude>
docker compose run --rm -T worker python -m app.enqueue status --auditoria <nome>
docker compose run --rm -T worker python -m app.enqueue show <id>
docker compose run --rm -T worker python -m app.enqueue relatorio <nome>
```

Repita o `status` a cada poucos segundos até o job sair de `pendente`/`processando`.

3. Ao explicar um `show`, confira:
   - **transcrição fiel?** Se não, o problema está no Whisper;
   - **item certo?** (só no modo identificar);
   - **status coerente com a fala?** Lembre que Conforme = situação adequada, mesmo em perguntas escritas
     ao contrário;
   - **comentário e evidência** sustentam o status?
   - **REVISAR**: explique o motivo.
4. O `relatorio` mostra a nota total e por seção e grava `data/resultados/relatorio_<nome>.csv` com os 123 itens.

Sugestões de falas para o usuário gravar:

| Fala | Item | Esperado |
|---|---|---|
| "O piso da cozinha está inteiro, sem rachaduras." | 1.1 | conforme |
| "Tem duas caixas de legumes direto no chão do estoque." | 7.7 | nao_conforme |
| "A maioria dos ralos tem tampa, mas o da copa está sem." | 1.2 | parcial |
| "Não tem fritura nesse hotel." | 12.12 | nao_se_aplica |
| "Achei um leite vencido na geladeira." | 9.7 | nao_conforme (não existe Parcial) |
| "Vi formigas na bancada de confeitaria." | 18.5 | nao_conforme |
| "Os colaboradores estão de touca, mas um cozinheiro está sem protetor de barba." | 15.7 | parcial |

## 6. Avaliação de qualidade (áudios reais)

1. De 20 a 30 áudios reais em `data/audios/`. Gabarito em `data/esperado.csv`: `arquivo;pergunta;status`, uma
   linha por áudio, feito por um humano antes de ver o resultado da IA.
2. `docker compose run --rm -T worker python -m app.evaluate --modo ambos` (e `--classificadores` conforme a chave).
3. Interprete o resumo:
   - **item**: acertou qual item o áudio avalia;
   - **status**: acertou o status quando o item estava certo;
   - **tudo**: item e status certos;
   - **confusões**: ex. `parcial->conforme`;
   - **nota esp/prev**: nota do gabarito versus a da IA;
   - **revisar**: quantos foram para revisão.

   Detalhes em `data/resultados/avaliacao_*.csv`.
4. Para corrigir um erro recorrente num item, ajuste o `criterio` dele em `data/perguntas.json` (não precisa
   rebuild). Mudanças em `worker/app/*.py` exigem `docker compose up -d --build worker`.

## 7. Diagnóstico

| Sintoma | Causa e solução |
|---|---|
| `error during connect` / `dockerDesktopLinuxEngine` / `Cannot connect to the Docker daemon` | O Docker Desktop está fechado. Abra e espere |
| `no configuration file provided` | O comando não está na raiz do projeto |
| `ANTHROPIC_API_KEY não configurada` | Cole a chave no `.env` e rode `docker compose up -d worker` |
| `401` / `authentication_error` | Chave inválida ou revogada |
| `credit balance is too low` | Falta crédito em Billing no console |
| `Modelo 'qwen3:8b' não encontrado` | `docker compose exec -T ollama ollama pull qwen3:8b` |
| Ollama sem memória ou muito lento | Pouca RAM no Docker. Aumente ou use só o `claude` |
| `esperado.csv precisa das colunas: arquivo;pergunta;status` | Gabarito no formato antigo. Use o modelo de `data/amostras/esperado.csv` |
| `status 'x' inválido para o item` (na avaliação) | O gabarito usa uma opção que o item não tem (ex.: parcial no 9.7) |
| `Pergunta 'x' não existe` | Id errado. Os ids seguem o PDF: `1.1` a `21.4` |
| Job parado em `pendente` | Worker parado: `docker compose up -d worker` e depois `docker compose logs --tail 50 worker` |
| `Arquivo não encontrado em data/audios` | Nome diferente: confira com `ls data/audios`, inclusive a extensão |
| `metadata_errors` no traceback | PyAV incompatível: confirme `av>=11,<16` em `worker/requirements.txt` e rebuild |
| Porta 5432 ou 11434 em uso | Outro Postgres ou Ollama na máquina: pare-o ou remova o mapeamento `ports` no `docker-compose.yml` |

## 8. Desligar

```bash
docker compose down        # mantém modelos e banco
docker compose down -v     # apaga também os volumes (modelos e banco). Só se o usuário pedir
```

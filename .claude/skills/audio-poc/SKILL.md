---
name: audio-poc
description: Instala, sobe, testa e diagnostica a PoC de classificação de áudio deste projeto (faster-whisper + Claude Haiku ou Ollama/Qwen, fila em Postgres, tudo em Docker). Use quando o usuário pedir para configurar, rodar, subir, testar, avaliar, validar ou desligar a PoC; para processar um áudio dele; para trocar a lista de perguntas; ou quando algo da PoC der erro.
---

# PoC de classificação de áudio

O usuário grava um áudio. O **faster-whisper** (`large-v3-turbo`, CPU, local) transcreve, e um LLM
identifica quais perguntas de `data/perguntas.json` o áudio responde, com resposta, evidência e confiança.
Há dois classificadores, com o mesmo prompt e o mesmo schema, para comparação:

- `ollama`: 100% local (Qwen3 8B). Não precisa de chave e é gratuito, mas fica mais lento em CPU.
- `claude`: Claude Haiku 5.5 via API. Precisa de `ANTHROPIC_API_KEY` e custa ~US$ 0,001 por áudio.

Arquivos principais: `docker-compose.yml`, `worker/app/` (`transcribe.py`, `classify.py`, `worker.py`,
`enqueue.py`, `evaluate.py`), `data/perguntas.json` (lista de perguntas), `data/amostras/` (4 áudios
sintéticos com gabarito, para o teste de fumaça). O README.md tem o detalhamento para humanos.

## Regras

- **Nunca peça a chave da Anthropic no chat e nunca exiba o conteúdo do `.env`.** Peça ao usuário para colar
  a chave ele mesmo no `.env`. Para checar se ela existe sem expor o valor, use
  `grep -c '^ANTHROPIC_API_KEY=sk-' .env` (retorna 1 ou 0).
- Áudios do usuário podem ter dados pessoais: não copie o conteúdo deles para fora da máquina e não faça
  commit de `data/audios/`, `data/cache/`, `data/resultados/` nem `.env` (já estão no `.gitignore`).
- Antes de downloads grandes (imagem + modelo do Whisper ~2 GB; modelo do Ollama ~5 GB), avise o tamanho.
- Ao rodar comandos `docker compose run` a partir do Claude Code, use `-T` (não há TTY).
- Rode todos os comandos na raiz do projeto (onde está o `docker-compose.yml`).
- Responda ao usuário em português, com passos curtos. Explique o resultado, não só mostre o JSON.

## 1. Verificar pré-requisitos

1. `docker info` precisa responder. Se der erro de conexão, o Docker Desktop está fechado. Peça ao usuário
   para abri-lo; se o caminho for conhecido, abra você mesmo e espere o `docker info` responder.
   Se o Docker não estiver instalado, oriente a instalar o Docker Desktop (docker.com) e pare aqui.
2. Memória do Docker: `docker info --format '{{.MemTotal}}'`.
   - Com menos de ~8 GB, use `--classificadores claude` e avise que o Ollama não vai caber.
   - Com 12 GB ou mais, os dois classificadores funcionam.
   - Se precisar de mais, oriente: Docker Desktop → Settings → Resources.
3. Disco livre: ~10 GB.

## 2. Configurar

1. Se não existir `.env`, copie `.env.example` para `.env`.
2. Pergunte ao usuário qual classificador ele quer testar:
   - **Claude**: peça para ele criar a chave em console.anthropic.com → Settings → API Keys (com crédito em
     Billing) e colar no `.env` em `ANTHROPIC_API_KEY=`. Sugira definir um limite de gasto mensal no console.
   - **Só local**: troque `CLASSIFICADOR_PADRAO=claude` para `CLASSIFICADOR_PADRAO=ollama` no `.env`.
   - **Os dois** (recomendado para comparar): faça as duas coisas.

## 3. Subir

```bash
docker compose up -d --build
docker compose ps            # postgres, ollama e worker devem estar "running"
```

Se o classificador `ollama` for usado, baixe o modelo uma vez (avise que são ~5 GB):

```bash
docker compose exec -T ollama ollama pull qwen3:8b
```

## 4. Teste de fumaça (amostras)

Copie as amostras para a pasta de trabalho, sem sobrescrever o gabarito do usuário se ele já existir:

```bash
cp data/amostras/*.wav data/audios/
[ -f data/esperado.csv ] || cp data/amostras/esperado.csv data/esperado.csv
docker compose run --rm -T worker python -m app.evaluate --classificadores ollama   # e/ou claude
```

Na primeira execução, o worker baixa o modelo do Whisper (~1,6 GB). Isso é normal.

**Resultado esperado:** `OK` nos 4 áudios e 100% de acerto exato. Em CPU, cada áudio leva alguns segundos
de transcrição e de ~15 a 40 s de classificação com o Ollama. Com o Claude, ~2 s por áudio.

## 5. Processar um áudio do usuário

1. Peça para ele copiar o áudio (wav, mp3, m4a, ogg, opus, webm, flac) para `data/audios/`, de preferência
   com um nome sem espaços nem acentos. Confira o nome com `ls data/audios`.
2. Enfileire, espere e mostre o resultado:

```bash
docker compose run --rm -T worker python -m app.enqueue add <arquivo> --classificador <ollama|claude>
docker compose run --rm -T worker python -m app.enqueue status
docker compose run --rm -T worker python -m app.enqueue show <id>
```

O status passa de `pendente` para `processando` e termina em `concluido` ou `erro`. Repita o `status` a cada
poucos segundos até terminar.

3. Explique o resultado ao usuário em três pontos:
   - **Transcrição:** está fiel ao que foi falado?
   - **`itens`:** quais perguntas foram identificadas. Lista vazia é correta quando o áudio não trata de
     nenhuma pergunta.
   - **`evidencia`:** o trecho citado sustenta a resposta?

   Se a transcrição está errada, o problema está no Whisper. Se a transcrição está certa e a classificação
   errada, o problema está no prompt ou nas perguntas.

Sugestões de falas para ele gravar (com a lista de perguntas padrão):

| Fala | Esperado |
|---|---|
| "Tô tomando o remédio certinho todo dia." | `adesao` |
| "A entrega atrasou e só tenho remédio para mais dois dias." | `entrega`, `estoque` |
| "Não senti nenhuma reação ao remédio." | `efeito_colateral` (resposta negativa) |
| "Fiquei na dúvida se a injeção é na barriga ou na coxa." | `duvida_aplicacao` |
| "Tô ótima, minha consulta é semana que vem, anota meu e-mail novo." | `bem_estar`, `consulta`, `contato` |
| "Hoje fez muito calor." | nenhuma |

## 6. Avaliação de qualidade (com áudios reais)

1. Coloque de 20 a 30 áudios em `data/audios/` e a lista real de perguntas em `data/perguntas.json`
   (formato `[{"id": "curto_sem_espaco", "texto": "Pergunta?"}]`).
2. Preencha `data/esperado.csv` (separador `;`, ids separados por vírgula, vazio quando o áudio não responde
   nenhuma pergunta). O gabarito deve ser feito por um humano antes de ver o resultado da IA.
3. Rode `docker compose run --rm -T worker python -m app.evaluate` (ou `--classificadores ollama|claude`).
4. Interprete o resumo:
   - **recall**: das perguntas esperadas, quantas a IA achou. Recall baixo significa que ela deixa passar.
   - **precisão**: das perguntas que ela marcou, quantas estavam certas. Precisão baixa significa que inventa.
   - **exato**: acertou o conjunto inteiro do áudio.

   Metas sugeridas para um MVP: recall ≥ 90% e precisão ≥ 85%. O detalhe de cada áudio fica em
   `data/resultados/*.csv`.
5. As transcrições ficam em cache em `data/cache/`, então novas rodadas só refazem a classificação.
   Mudanças em `perguntas.json` ou `esperado.csv` não exigem rebuild; mudanças em `worker/app/*.py` exigem
   `docker compose up -d --build worker`.

## 7. Diagnóstico

| Sintoma | Causa e solução |
|---|---|
| `error during connect` / `dockerDesktopLinuxEngine` / `Cannot connect to the Docker daemon` | O Docker Desktop está fechado. Abra e espere |
| `no configuration file provided` | O comando não está na raiz do projeto |
| `ANTHROPIC_API_KEY não configurada` | A chave não está no `.env`. Depois de colar, rode `docker compose up -d worker` |
| `401` / `authentication_error` | Chave inválida ou revogada. Gere outra no console |
| `credit balance is too low` / `400` sobre crédito | Falta crédito em Billing no console |
| `Modelo 'qwen3:8b' não encontrado` | `docker compose exec -T ollama ollama pull qwen3:8b` |
| Ollama com erro de memória ou muito lento | Pouca RAM no Docker. Aumente a memória ou use só o `claude` |
| Job parado em `pendente` | O worker não está rodando: `docker compose up -d worker` e depois `docker compose logs --tail 50 worker` |
| `Áudio não encontrado` / `Arquivo não encontrado em data/audios` | Nome diferente: confira com `ls data/audios`, inclusive a extensão |
| `metadata_errors` no traceback | PyAV incompatível: confirme `av>=11,<16` em `worker/requirements.txt` e rebuild |
| Porta 5432 ou 11434 em uso | Outro Postgres ou Ollama na máquina: pare-o ou remova o mapeamento `ports` no `docker-compose.yml` (a PoC não precisa das portas expostas) |
| Detalhe de um erro | `docker compose run --rm -T worker python -m app.enqueue show <id>` ou `docker compose logs --tail 100 worker` |

## 8. Desligar

```bash
docker compose down        # mantém os modelos e o banco para a próxima vez
docker compose down -v     # apaga também os volumes (modelos e banco). Só se o usuário pedir
```

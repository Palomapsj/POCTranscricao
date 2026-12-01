# Contexto do projeto: PoC de auditoria de segurança alimentar por áudio

Responda sempre em **português do Brasil**.

## O que é

Um auditor de segurança alimentar visita a cozinha de um hotel da rede Accor e preenche o questionário
*Relatório de Auditoria em Segurança Alimentar - Rede Accor* (plataforma SULTS). Em vez de digitar, ele
**grava um áudio por item** do questionário. A IA:

1. transcreve o áudio (faster-whisper, local);
2. classifica o item como `nao_conforme`, `parcial`, `conforme` ou `nao_se_aplica` e escreve o comentário;
3. soma os pontos e gera a **nota da auditoria**.

A PoC roda pela linha de comando e também tem **front-end React** (`web/`) e **API .NET** (`api/`), por
enquanto com usuários e auditorias mockados (ver "Front-end e API").

## Regras de negócio (decididas com a dona do projeto)

- **Um áudio = um item. Vários áudios = uma auditoria** (identificada por um texto, ex.: `hotel-centro-2026-11`).
- O item pode ser **informado** (o auditor escolhe a pergunta e grava; é o modo preferido, mais preciso) ou
  **identificado pela IA** entre os 123 itens.
- Questionário em `data/perguntas.json`: **123 itens pontuáveis** (seções 1 a 21), **7.800 pontos**. Cada item:
  `id` ("1.1" a "21.4"), `secao`, `texto`, `pontos` (as chaves presentes dizem quais opções existem; sem
  `parcial` = o item não tem Parcial), `nao_se_aplica` (false = não aceita NA, só nos itens 11.3 e 19.12) e,
  opcionalmente, `criterio`.
- A seção 22 do PDF (*Plastic Free*, sem pontos) **ficou de fora** por enquanto.
- **Nota = pontos obtidos ÷ pontos possíveis dos itens avaliados. "Não se aplica" sai do total possível.**
  Itens sem áudio = "não avaliados" (fora da nota, listados à parte). Item gravado de novo: **vale o último áudio**.
- Vão para **revisão humana** (`revisar: true`): confiança < 0,6, status não permitido para o item, ou áudio
  que não corresponde a nenhum item.
- Itens "ao contrário" (7.7, 12.2, 12.8, 14.3, 15.8, 18.3 a 18.6...): **Conforme = situação adequada**.
- O PDF original do questionário **não vai para o repositório**. O questionário é material do cliente
  (Accor/Controlsano). Não envie esse conteúdo para serviços externos além da API do classificador.

## Arquitetura atual

```
docker-compose.yml  ->  postgres (pgvector/pg16) + ollama + worker (Python 3.12) + api (.NET 8)
web/ (React, roda com npm run dev)  ->  api  ->  tabela jobs  ->  worker
```

- **Fila = tabela `jobs`** no Postgres (`SELECT ... FOR UPDATE SKIP LOCKED`). Colunas: `id`, `audio_path`
  (relativo a `data/audios/`), `auditoria`, `pergunta_id` (opcional), `classificador` (`claude` | `ollama`),
  `status` (`pendente` → `processando` → `concluido` | `erro`), `transcricao`, `resultado` (JSONB), `erro`,
  `duracao_seg`, `criado_em`, `atualizado_em`. As migrações ficam em `db/init.sql` e em `worker/app/db.py`
  (idempotentes).
- **Para criar um job basta salvar o áudio em `data/audios/` e fazer o `INSERT`.** O worker processa sozinho.
  É assim que uma API ou um front deve integrar.
- Formato de `resultado`:
  ```json
  {
    "item": {"pergunta_id": "7.7", "status": "nao_conforme", "comentario": "...", "evidencia": "...",
             "confianca": 0.95, "revisar": false, "motivos_revisao": [], "pontos": 0},
    "pergunta_informada": true,
    "metricas": {"segundos_transcricao": 3.3, "segundos_classificacao": 15.1, "tokens_entrada": 667,
                 "tokens_saida": 111, "custo_usd": 0.0, "modelo": "qwen3:8b"}
  }
  ```
  `pontos` é `null` quando o status é `nao_se_aplica` ou inválido. `pergunta_id` é `null` quando o áudio não
  corresponde a nenhum item.
- Classificadores com o mesmo prompt e o mesmo JSON Schema: **Claude Haiku 5.5** (`claude-haiku-5-5`, saída
  estruturada, cache de prompt) e **Ollama Qwen3 8B** (local, `num_ctx` 16384).

### Arquivos principais (`worker/app/`)

| Arquivo | Papel |
|---|---|
| `transcribe.py` | faster-whisper `large-v3-turbo`, CPU, int8, VAD, `language=pt` |
| `perguntas.py` | carga do questionário, `opcoes_permitidas()`, rótulos dos status |
| `classify.py` | prompt de auditoria, schema, backends claude/ollama, `_validar()` (revisão humana) |
| `pontuacao.py` | `consolidar(perguntas, {id: status})` → nota total e por seção |
| `worker.py` | loop da fila |
| `enqueue.py` | CLI: `add`, `add-all`, `status`, `show`, `relatorio` (gera `data/resultados/relatorio_<auditoria>.csv`) |
| `evaluate.py` | avaliação contra `data/esperado.csv` (`arquivo;pergunta;status`), modos `informada` / `identificar` |

Os áudios de amostra estão em `data/amostras/` (8 narrações de auditor com gabarito). Resultado medido: 8 de 8
certos nos dois modos com o Ollama.

## Como rodar

Use a skill **`/audio-poc`** (`.claude/skills/audio-poc/SKILL.md`): ela cobre setup, teste de fumaça, fluxo de
auditoria, avaliação e diagnóstico. Comandos `docker compose run` disparados pelo Claude Code precisam de `-T`.

## Front-end e API (fase atual: dados mockados)

**Divisão decidida com a dona do projeto:** Python só para a IA (o worker); **todo o resto é .NET**. Não há FastAPI.

```
web/ (React 19 + Vite + Tailwind v4)  ->  api/ (ASP.NET Core 8)  ->  tabela jobs  ->  worker Python (Whisper + Claude/Ollama)
```

- **Ainda não há banco para usuários e auditorias** (decisão: trabalhar com JSON até validar as telas). A API usa
  interfaces (`api/Dados/Repositorios.cs`) implementadas por `MockStore`: cadastros em `api/Mock/seed.json`
  (inclui os usuários de teste), estado em `data/mock/estado.json` (fora do git). O worker continua lendo
  `data/perguntas.json`, sem mudanças.
- **`Ia:Modo`:** `mock` (padrão: resultado fictício, sem Docker) ou `worker` (fila real). Detalhes em `api/README.md`.
- **Modelo:** cliente (rede) → unidade → checklist → auditoria (auditor; status `em_captura` → `em_revisao` |
  `concluida`). Cada áudio é um job com `jobs.auditoria = chaveJobs` da auditoria (`web-<id>-<sufixo>`).
- **Perfis:** auditor (cria e grava as próprias auditorias), revisor (vê todas), admin (tudo + usuários).
  O próprio auditor cria a auditoria; agendar/atribuir para outro auditor ficou para depois.
- **Nota:** `api/Dominio/Pontuacao.cs` replica `worker/app/pontuacao.py`. Se a regra mudar, mude nos dois.
- **Itens críticos:** pontuação ≥ 400 (7.4, 9.7, 12.1, 15.3, 18.4).
- **Visual:** vermelho e preto, Oswald + Work Sans, modo claro/escuro (tokens em `web/src/index.css`). O fluxo das
  telas segue um app de checklist por voz mostrado pela dona do projeto.
- **Portas:** API 5080, front 5180 (a 5173 é de outro projeto dela).
- **Próximas fases:** banco para usuários e auditorias, fotos (câmera), exportar PDF, telas de cadastro
  (clientes, unidades, checklists), revisor corrigindo itens (`PATCH`), agendamento de auditorias, migrar para .NET 10.

## Cuidados

- **Nunca peça a chave da Anthropic no chat e nunca exiba o `.env`.** Ela fica só no `.env`, que está no
  `.gitignore`.
- Não faça commit de `data/audios/`, `data/cache/`, `data/resultados/`, `data/esperado.csv` nem `.env`.
- Repositório: https://github.com/Palomapsj/POCTranscricao (privado, branch `main`). Só faça push com o ok da
  dona do projeto. A checagem automática do Claude Code já bloqueou o push por causa do questionário do
  cliente; nesse caso, peça para ela rodar `git push` manualmente.

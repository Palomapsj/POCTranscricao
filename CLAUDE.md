# Contexto do projeto: PoC de auditoria de segurança alimentar por áudio

Responda sempre em **português do Brasil**.

## O que é

Um auditor de segurança alimentar visita a cozinha de um hotel da rede Accor e preenche o questionário
*Relatório de Auditoria em Segurança Alimentar - Rede Accor* (plataforma SULTS). Em vez de digitar, ele
**grava um áudio por item** do questionário. A IA:

1. transcreve o áudio (faster-whisper, local);
2. classifica o item como `nao_conforme`, `parcial`, `conforme` ou `nao_se_aplica` e escreve o comentário;
3. soma os pontos e gera a **nota da auditoria**.

Hoje a PoC funciona pela linha de comando. **Ainda não existe API HTTP nem front-end.**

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
docker-compose.yml  ->  postgres (pgvector/pg16) + ollama + worker (Python 3.12)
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

## Front-end (próxima fase)

Ainda não há decisão de stack. Pontos já levantados:

- O front precisa de uma **API HTTP** na frente do banco. Opções: ASP.NET Core (stack do time) ou FastAPI
  (mesmo container Python). Endpoints mínimos sugeridos:
  - `GET /perguntas`: questionário, para a tela de escolher o item;
  - `POST /auditorias/{auditoria}/audios` (multipart: áudio + `pergunta_id` opcional + `classificador`): salva
    em `data/audios/`, insere o job e retorna o `id`;
  - `GET /jobs/{id}`: status e resultado, consultado por polling até `concluido` ou `erro`;
  - `GET /auditorias/{auditoria}`: lista de jobs com o resultado de cada item;
  - `GET /auditorias/{auditoria}/relatorio`: nota total e por seção (reusar `pontuacao.consolidar`);
  - (futuro) `PATCH` para o revisor humano corrigir status ou comentário.
- **Gravação no navegador:** `MediaRecorder` (gera webm/opus no Chrome e mp4 no Safari). O worker já aceita
  esses formatos (PyAV).
- Telas naturais: lista de seções e itens com o status de cada um → gravar o áudio de um item → ver a
  transcrição, o status, o comentário e os pontos (com aviso de "revisar") → relatório da auditoria.
- O processamento é assíncrono (~5 a 30 s por áudio no Ollama em CPU, ~2 s de classificação no Claude).
  A interface deve mostrar "processando".

## Cuidados

- **Nunca peça a chave da Anthropic no chat e nunca exiba o `.env`.** Ela fica só no `.env`, que está no
  `.gitignore`.
- Não faça commit de `data/audios/`, `data/cache/`, `data/resultados/`, `data/esperado.csv` nem `.env`.
- Repositório: https://github.com/Palomapsj/POCTranscricao (privado, branch `main`). Só faça push com o ok da
  dona do projeto. A checagem automática do Claude Code já bloqueou o push por causa do questionário do
  cliente; nesse caso, peça para ela rodar `git push` manualmente.

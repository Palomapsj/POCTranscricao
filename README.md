# PoC: classificação de áudio com IA (open source + híbrido)

O usuário grava um áudio. O **Whisper** (local, open source) transcreve e um **LLM** identifica quais perguntas
de uma lista pré-definida foram respondidas, com resposta, trecho de evidência e confiança.

O objetivo da PoC é **medir com seus áudios reais** qual opção atende:

| Opção | Transcrição | Classificação | Custo |
|---|---|---|---|
| **A, 100% local** | faster-whisper | Ollama + Qwen3 8B | só o servidor |
| **B, híbrida** | faster-whisper | Claude Haiku 5.5 (API) | servidor + ~US$ 0,001/áudio |

```
data/audios/*.m4a ─► [worker] faster-whisper ─► transcrição ─► [claude | ollama] ─► JSON
                         ▲                                                          │
                  fila = tabela jobs (Postgres, SKIP LOCKED)  ◄─────────────────────┘
```

## Começo rápido com o Claude Code (recomendado)

Este projeto traz uma skill (`.claude/skills/audio-poc`) que ensina o Claude Code a instalar, rodar e testar a PoC.

1. Instale o **Docker Desktop** (docker.com) e deixe-o aberto.
2. Clone o repositório e abra a pasta no **Claude Code**: no app desktop, aba Code, ou `claude` no terminal dentro da pasta.
   ```powershell
   git clone https://github.com/Palomapsj/POCTranscricao.git
   cd POCTranscricao
   ```
3. Peça: **`/audio-poc`**, ou simplesmente *"configure e teste a PoC de áudio"*.

O Claude verifica o Docker, cria o `.env`, sobe os containers, roda o teste com os 4 áudios de amostra
(`data/amostras/`) e depois te ajuda a testar com áudios seus.
**A chave da Anthropic é opcional**: sem ela, tudo roda localmente com o Ollama. Se for usar o Claude,
cole a chave você mesmo no `.env`. Nunca mande a chave no chat.

## Pré-requisitos

- Docker Desktop. Reserve **~12 GB de RAM** para o Docker se for rodar o Ollama com modelo de 8B.
- ~8 GB de disco: modelo do Whisper (~1,6 GB) + modelo do Ollama (~5 GB).
- Para a opção B: uma chave da API Anthropic (console.anthropic.com).

## Subindo

```powershell
cd POCTranscricao
copy .env.example .env          # edite e coloque ANTHROPIC_API_KEY
docker compose up -d --build
docker compose exec ollama ollama pull qwen3:8b     # só para a opção A (~5 GB)
```

Na primeira transcrição, o worker baixa o modelo do Whisper (fica guardado no volume `whisper-models`).

## 1. Avaliar qualidade (o mais importante)

1. Coloque de 20 a 30 áudios reais em `data/audios/` (wav, mp3, m4a, ogg, webm...).
2. Edite `data/perguntas.json` com a sua lista de perguntas (`id` curto + `texto`).
3. Copie `data/esperado.exemplo.csv` para `data/esperado.csv` e preencha o gabarito: para cada áudio,
   os ids das perguntas que ele responde, separados por vírgula (vazio se não responde nenhuma).
4. Rode:

```powershell
docker compose run --rm worker python -m app.evaluate
```

A saída tem uma linha por áudio e um resumo comparando os classificadores:

```
classificador   n  erros   exato  precisão  recall     F1    seg  US$/áudio
claude         30      0     87%       93%     90%   0.91    2.1    0.00090
ollama         30      0     70%       81%     78%   0.79   48.0    0.00000
```
*(números ilustrativos)*

- **exato**: acertou exatamente o conjunto de perguntas do áudio.
- **precisão**: das perguntas que a IA marcou, quantas estavam certas (baixa = inventa).
- **recall**: das perguntas esperadas, quantas a IA encontrou (baixo = deixa passar).

O detalhe de cada áudio, com resposta e evidência, vai para `data/resultados/avaliacao_<classificador>_<data>.csv`.
As transcrições ficam em cache (`data/cache/`), então rodar de novo só refaz a classificação.
Assim dá para iterar no prompt ou na lista de perguntas rapidamente.

Para rodar só um classificador: `--classificadores claude` ou `--classificadores ollama`.

## 2. Testar o fluxo de fila (como seria em produção)

O worker já fica rodando (`docker compose up -d`) e processa a tabela `jobs`:

```powershell
docker compose run --rm worker python -m app.enqueue add audio01.m4a --classificador claude
docker compose run --rm worker python -m app.enqueue add-all --classificador ollama
docker compose run --rm worker python -m app.enqueue status
docker compose run --rm worker python -m app.enqueue show 1
docker compose logs -f worker
```

Em produção, a API (ASP.NET Core) só precisa salvar o áudio e fazer um `INSERT INTO jobs`.
O worker não muda.

## Ajustes

| Variável (.env) | Padrão | Quando mudar |
|---|---|---|
| `WHISPER_MODEL` | `large-v3-turbo` | Máquina fraca: `medium` ou `small` (mais rápidos, menos precisos) |
| `CLAUDE_MODEL` | `claude-haiku-5-5` | Se a acurácia não bastar, teste `claude-sonnet-5-5` (~20x mais caro, ainda centavos) |
| `OLLAMA_MODEL` | `qwen3:8b` | Teste também `gemma3` ou outros. Rode `ollama pull` antes |
| `OLLAMA_THINK` | `false` | `true` pode melhorar a acurácia do Qwen3, mas fica bem mais lento em CPU |

## Estrutura

```
docker-compose.yml       Postgres (pgvector) + Ollama + worker
db/init.sql              tabela jobs (fila)
worker/app/
  transcribe.py          faster-whisper (CPU, int8, VAD)
  classify.py            prompt + JSON Schema + backends claude/ollama
  worker.py              loop da fila
  enqueue.py             CLI: enfileirar / status / ver resultado
  evaluate.py            avaliação contra o gabarito
data/
  perguntas.json         lista de perguntas (edite)
  esperado.exemplo.csv   modelo do gabarito
  amostras/              4 áudios sintéticos (voz do Windows) + gabarito, para o teste de fumaça
  audios/                seus áudios (fora do git)
```

## LGPD

Na opção A nada sai do servidor. Na opção B, **só o texto transcrito** vai para a API da Anthropic,
nunca o áudio. Para dados reais de pacientes, valide com o DPO antes, ou anonimize as transcrições
na PoC (troque nomes e documentos).

## Próximos passos depois da PoC

- API ASP.NET Core com upload (`INSERT INTO jobs`) e front PWA com `MediaRecorder`.
- Pré-filtro por embeddings (pgvector já habilitado) se a lista passar de ~100 perguntas.
- Tela de revisão humana para itens com `confianca` baixa.

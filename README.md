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

Este projeto traz uma **skill do Claude Code**, a `audio-poc`. Ela é um manual que ensina o Claude a instalar,
rodar, testar e diagnosticar esta PoC por você. Você conversa em português e o Claude executa os comandos.

### O que você precisa

- **Docker Desktop** instalado (docker.com) e **aberto**.
- **Claude Code**: o app desktop do Claude (aba **Code**) ou o `claude` no terminal.
- **Git**, para clonar o repositório.
- Opcional: uma chave da API Anthropic (para testar o classificador Claude). Sem ela, tudo roda localmente.

### Passo a passo

1. **Clone o repositório:**
   ```powershell
   git clone https://github.com/Palomapsj/POCTranscricao.git
   ```
2. **Abra a pasta `POCTranscricao` no Claude Code:**
   - **App desktop:** aba **Code** → selecione a pasta `POCTranscricao` como pasta de trabalho.
   - **Terminal:** `cd POCTranscricao` e depois `claude`.
3. **Chame a skill**, digitando no chat:
   ```
   /audio-poc
   ```
   Pedir em linguagem natural também funciona, por exemplo *"configure e teste a PoC de áudio"*. O Claude
   reconhece e carrega a skill sozinho.

Não é preciso instalar a skill: ela vem dentro do projeto, em `.claude/skills/audio-poc/SKILL.md`, e o
Claude Code a encontra automaticamente quando a pasta é aberta.

### O que a skill faz por você

Na primeira vez, o Claude segue esta ordem, explicando cada passo e pedindo sua confirmação quando precisa:

1. **Verifica o ambiente:** se o Docker está aberto, se tem memória e disco suficientes.
2. **Configura:** cria o `.env` e pergunta qual classificador você quer testar (Claude, só local ou os dois).
3. **Sobe os containers** e baixa os modelos. Ele avisa antes: são ~2 GB do Whisper e ~5 GB do Ollama.
4. **Roda o teste de fumaça** com os 4 áudios de amostra (`data/amostras/`). O esperado é 4 de 4 certos.
5. **Te ajuda a testar com seus áudios** e explica o resultado: a transcrição, as perguntas identificadas
   e o trecho de evidência.

### Exemplos do que pedir

Depois do setup, é só conversar. Alguns exemplos:

| Você quer... | Peça algo como |
|---|---|
| Testar um áudio seu | *"Coloquei o arquivo `meu_audio.ogg` em data/audios, processa com o ollama e me explica o resultado"* |
| Comparar os modelos | *"Roda a avaliação com claude e ollama e me diz qual foi melhor"* |
| Usar suas perguntas | *"Troca a lista de perguntas por estas: ..."* |
| Avaliar com áudios reais | *"Me ajuda a montar o gabarito e rodar a avaliação de qualidade"* |
| Entender um erro | *"Deu erro no job 7, o que aconteceu?"* |
| Ideias de teste | *"Me dá sugestões de falas para gravar e testar"* |
| Encerrar | *"Desliga a PoC"* |

### Chave da Anthropic (opcional)

- **Sem chave:** tudo roda localmente com o Ollama (Qwen3), gratuito e sem enviar dados para fora.
- **Com chave**, para testar o Claude Haiku: crie a sua em **console.anthropic.com → Settings → API Keys**
  (com crédito em Billing) e **cole você mesmo** no arquivo `.env`, na linha `ANTHROPIC_API_KEY=`.
  **Nunca mande a chave no chat.** A skill instrui o Claude a nunca pedir nem exibir a chave.
  Cada pessoa usa a própria chave, porque o custo vai para a conta de quem é dona dela.

### Atualizações

Quando houver novidades no repositório, rode `git pull` na pasta, ou peça ao Claude: *"atualiza o projeto e
reinicia a PoC"*.

> Prefere fazer tudo manualmente, sem o Claude? Siga as seções abaixo.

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

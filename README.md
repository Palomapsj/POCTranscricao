# PoC: auditoria de segurança alimentar por áudio

O auditor grava **um áudio por item** do questionário *Relatório de Auditoria em Segurança Alimentar,
Rede Accor* (SULTS). A IA transcreve o áudio e classifica o item como **Não conforme, Parcial, Conforme
ou Não se aplica**, escreve o comentário e calcula a **nota da auditoria**.

| Etapa | Ferramenta |
|---|---|
| Transcrição | **faster-whisper** `large-v3-turbo`, local, em CPU, open source |
| Classificação | **Claude Haiku 5.5** (API) **ou** **Ollama + Qwen3 8B** (100% local), para comparar |
| Fila e resultados | PostgreSQL (tabela `jobs`, `SKIP LOCKED`) |

```
áudio do item ─► [worker] faster-whisper ─► transcrição ─► [claude | ollama] ─► status + comentário + pontos
                                                                                     │
                 auditoria = vários áudios ─► relatório: nota por seção e total ◄────┘
```

**Exemplo:** a fala *"Na câmara fria encontrei três caixas de frango direto no chão, sem pallet"* no item
**7.7** resulta em **Não conforme (0 de 40 pts)**, com o comentário *"Três caixas de frango congelado
armazenadas diretamente no piso da câmara fria"*.

### O questionário (`data/perguntas.json`)

- **123 itens pontuáveis** (seções 1 a 21), **7.800 pontos**, transcritos do PDF com as opções e os pontos
  de cada item.
- As opções variam por item: muitos **não têm "Parcial"** (ex.: 9.7, 12.1, 15.3, 18.4) e dois **não têm
  "Não se aplica"** (11.3 e 19.12). Se a IA marcar uma opção que o item não tem, o resultado vai para revisão.
- Os itens escritos "ao contrário" (7.7, 12.2, 12.8, 14.3, 15.8, 18.3 a 18.6...) têm um `criterio`
  explicando que **Conforme = situação adequada**.
- A seção 22 (*Plastic Free*) **não vale pontos** e tem outro formato. Ficou de fora desta fase.

### Regras de pontuação

- **Nota = pontos obtidos ÷ pontos possíveis dos itens avaliados.**
- **Não se aplica sai do total possível.** Itens sem áudio ficam como "não avaliados", também fora da nota,
  e são listados à parte.
- Se um item for gravado mais de uma vez, **vale o último áudio**.
- Vão para **revisão humana**: confiança abaixo de 0,6, opção não permitida para o item, ou áudio que não
  corresponde a nenhum item.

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
   Pedir em linguagem natural também funciona, por exemplo *"configure e teste a PoC de áudio"*.

Não é preciso instalar a skill: ela vem dentro do projeto, em `.claude/skills/audio-poc/SKILL.md`.

### O que a skill faz por você

1. **Verifica o ambiente:** se o Docker está aberto, se tem memória e disco suficientes.
2. **Configura:** cria o `.env` e pergunta qual classificador você quer testar (Claude, só local ou os dois).
3. **Sobe os containers** e baixa os modelos. Ele avisa antes: são ~2 GB do Whisper e ~5 GB do Ollama.
4. **Roda o teste de fumaça** com as 8 narrações de auditor de `data/amostras/`. O esperado é 8 de 8 certos.
5. **Te ajuda a testar com seus áudios** e a montar o relatório de uma auditoria.

### Exemplos do que pedir

| Você quer... | Peça algo como |
|---|---|
| Classificar um áudio | *"Coloquei `piso.ogg` em data/audios, é do item 1.1 da auditoria hotel-centro, processa e me explica"* |
| Deixar a IA achar o item | *"Processa `camara.ogg` na auditoria hotel-centro sem informar o item"* |
| Ver a nota | *"Gera o relatório da auditoria hotel-centro"* |
| Comparar os modelos | *"Roda a avaliação com claude e ollama nos dois modos"* |
| Ideias de teste | *"Me dá sugestões de falas de auditor para gravar"* |
| Entender um erro | *"Deu erro no job 7, o que aconteceu?"* |
| Encerrar | *"Desliga a PoC"* |

### Chave da Anthropic (opcional)

- **Sem chave:** tudo roda localmente com o Ollama (Qwen3), gratuito e sem enviar dados para fora.
- **Com chave**, para testar o Claude Haiku: crie a sua em **console.anthropic.com → Settings → API Keys**
  (com crédito em Billing) e **cole você mesmo** no `.env`, na linha `ANTHROPIC_API_KEY=`.
  **Nunca mande a chave no chat.** Cada pessoa usa a própria chave, porque o custo vai para a conta de quem é dona dela.

### Atualizações

`git pull` na pasta, ou peça ao Claude: *"atualiza o projeto e reinicia a PoC"*.

> Prefere fazer tudo manualmente, sem o Claude? Siga as seções abaixo.

## Pré-requisitos (manual)

- Docker Desktop, com **~12 GB de RAM** reservados se for usar o Ollama.
- ~8 GB de disco: modelo do Whisper (~1,6 GB) + modelo do Ollama (~5 GB).

## Subindo

```powershell
cd POCTranscricao
copy .env.example .env          # opcional: coloque ANTHROPIC_API_KEY
docker compose up -d --build
docker compose exec ollama ollama pull qwen3:8b     # para o classificador local (~5 GB)
```

## 1. Teste de fumaça (amostras)

```powershell
copy data\amostras\*.wav data\audios\
copy data\amostras\esperado.csv data\esperado.csv
docker compose run --rm worker python -m app.evaluate --classificadores ollama --modo ambos
```

As 8 amostras são narrações sintéticas (voz do Windows) que cobrem os 4 status, itens sem "Parcial", um
item "ao contrário" (7.7) e um "Não se aplica". O esperado é 8 de 8 certos nos dois modos.

- `--modo informada`: o item é informado (como num app em que o auditor abre a pergunta e grava). Mede só o status.
- `--modo identificar`: a IA descobre qual dos 123 itens o áudio avalia. Mede o item e o status.
- `--classificadores claude,ollama`: compara os dois (o Claude precisa da chave).

## 2. Fluxo de uma auditoria

```powershell
# um áudio por item; com --pergunta quando o item é conhecido
docker compose run --rm worker python -m app.enqueue add piso.ogg --auditoria hotel-centro --pergunta 1.1
docker compose run --rm worker python -m app.enqueue add camara.ogg --auditoria hotel-centro     # IA identifica o item

docker compose run --rm worker python -m app.enqueue status --auditoria hotel-centro
docker compose run --rm worker python -m app.enqueue show 5
docker compose run --rm worker python -m app.enqueue relatorio hotel-centro
```

O `relatorio` mostra a nota total e por seção, os itens avaliados, o que precisa de revisão, e grava
`data/resultados/relatorio_<auditoria>.csv` com os 123 itens (os não avaliados aparecem como "Não avaliado").

**Tempos medidos em CPU (24 núcleos), áudios de ~10 s:** transcrição em ~3 a 4 s. Classificação com o Ollama
em ~15 s com o item informado, ou ~25 s identificando o item (o primeiro áudio leva ~2,5 min enquanto o
questionário entra no cache). Com o Claude, ~2 s.

## 3. Avaliação de qualidade (com áudios reais)

1. Grave de 20 a 30 áudios reais de auditores e coloque em `data/audios/`.
2. Preencha `data/esperado.csv`, um áudio por linha: `arquivo;pergunta;status`, com o status em
   `conforme`, `parcial`, `nao_conforme` ou `nao_se_aplica`.
3. Rode `docker compose run --rm worker python -m app.evaluate --modo ambos`.
4. O resumo mostra o acerto de **item**, **status** e **tudo**, além das **confusões** (ex.: `parcial->conforme`),
   da nota esperada versus a prevista, e de quantos foram para revisão. O detalhe fica em `data/resultados/*.csv`.

As transcrições ficam em cache (`data/cache/`), então mudar o prompt ou os critérios e rodar de novo é rápido.

## Ajustes

| Variável (.env) | Padrão | Quando mudar |
|---|---|---|
| `WHISPER_MODEL` | `large-v3-turbo` | Máquina fraca: `medium` ou `small` |
| `CLAUDE_MODEL` | `claude-haiku-5-5` | Se a acurácia não bastar, teste `claude-sonnet-5-5` |
| `OLLAMA_MODEL` | `qwen3:8b` | Outros modelos locais (rode `ollama pull` antes) |
| `OLLAMA_THINK` | `false` | `true` pode melhorar a acurácia do Qwen3, mas fica bem mais lento em CPU |

Para melhorar a classificação de um item específico, acrescente ou ajuste o campo `criterio` dele em
`data/perguntas.json`. Não precisa reiniciar nada.

## Estrutura

```
docker-compose.yml       Postgres (pgvector) + Ollama + worker
db/init.sql              tabela jobs (fila, auditoria, item)
worker/app/
  transcribe.py          faster-whisper (CPU, int8, VAD)
  perguntas.py           carga do questionário e opções permitidas por item
  classify.py            prompt de auditoria + JSON Schema + backends claude/ollama + validação
  pontuacao.py           nota por item, seção e total (NA fora do total)
  worker.py              loop da fila
  enqueue.py             CLI: add / add-all / status / show / relatorio
  evaluate.py            avaliação contra gabarito (modos informada e identificar)
data/
  perguntas.json         123 itens do questionário Accor (SULTS)
  amostras/              8 narrações de auditor + gabarito (teste de fumaça)
  exemplos/              lista de perguntas da versão anterior (programa de pacientes)
  audios/                seus áudios (fora do git)
```

## Dados e privacidade

No modo 100% local (Ollama), nada sai da máquina. Com o Claude, **só o texto transcrito** vai para a API
da Anthropic, nunca o áudio.

## Front-end e API (telas)

Além da linha de comando, a PoC tem telas web para o auditor: login, lista de auditorias, nova auditoria
(cliente → unidade → checklist), captura por voz ("segure para gravar"), relatório e gestão de usuários.

| Parte | Pasta | Tecnologia | Detalhes |
|---|---|---|---|
| Front-end | `web/` | React + Vite + Tailwind (vermelho e preto, claro/escuro) | [web/README.md](web/README.md) |
| API | `api/` | ASP.NET Core 8: login, usuários, auditorias, áudios e nota | [api/README.md](api/README.md) |
| IA | `worker/` | Python (sem mudanças) | seções acima |

Nesta fase, **usuários e auditorias são mockados** (JSON), e a API pode simular a IA, para testar as telas sem
Docker:

```powershell
cd api; dotnet run              # API em http://localhost:5080 (IA simulada)
```

```powershell
cd web; npm install; npm run dev    # telas em http://localhost:5180
```

Os usuários de teste (auditor, revisor e admin) estão em `api/Mock/seed.json`. Para usar a IA de verdade, rode
a API com `Ia__Modo=worker` ou suba tudo com `docker compose up -d --build`.

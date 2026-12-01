# API .NET: Auditoria por voz

ASP.NET Core 8 (minimal API). Cuida de **tudo que não é IA**: login, usuários e perfis, clientes, unidades,
checklists, auditorias, envio de áudios, nota e relatório. A IA (Whisper + Claude/Ollama) continua no
**worker Python**, que consome a fila `jobs` do Postgres.

```powershell
cd api
dotnet run          # http://localhost:5080
```

## Modo da IA (`Ia:Modo`)

| Modo | O que acontece com o áudio | Precisa de Docker? |
|---|---|---|
| `mock` (padrão) | Guarda o arquivo em `data/mock/audios` e devolve um resultado **fictício** em 3 a 6 s | Não |
| `worker` | Salva em `data/audios/web/...` e insere na tabela `jobs`; o worker transcreve e classifica de verdade | Sim (postgres + worker + ollama) |

```powershell
$env:Ia__Modo = "worker"; dotnet run
```

Ou suba tudo pelo Docker (a API entra no `docker-compose.yml` já no modo `worker`, na porta 5080):

```powershell
docker compose up -d --build
```

## Dados (fase mock)

Ainda não há banco para usuários e auditorias. Tudo fica atrás de interfaces (`Dados/Repositorios.cs`),
implementadas hoje por `Dados/MockStore.cs`:

- **Cadastros fixos** (clientes, unidades, checklists e usuários de teste): `Mock/seed.json`. As senhas dos
  usuários de teste estão nesse arquivo.
- **Checklist**: os itens vêm do arquivo indicado no seed (hoje `data/perguntas.json`, o mesmo do worker).
  Itens com 400 pts ou mais aparecem como **críticos**.
- **Estado** (usuários criados, auditorias, jobs do modo mock): `data/mock/estado.json`, fora do git. Apague o
  arquivo para começar do zero.

Quando entrar o banco, basta uma implementação Postgres das mesmas interfaces; os endpoints não mudam.

## Endpoints

Todos exigem `Authorization: Bearer <token>`, exceto o login.

| Método | Rota | Quem |
|---|---|---|
| POST | `/api/auth/login` | todos |
| GET | `/api/auth/me` | logado |
| GET/POST | `/api/usuarios`, PUT `/api/usuarios/{id}` | admin |
| GET | `/api/config` (modo da IA, classificadores) | logado |
| GET | `/api/clientes`, `/api/clientes/{id}/unidades`, `/api/checklists?clienteId=`, `/api/checklists/{id}/itens` | logado |
| GET | `/api/auditorias` (indicadores + lista) | auditor vê as suas; revisor e admin, todas |
| POST | `/api/auditorias` `{ unidadeId, checklistId }` | auditor, admin |
| GET | `/api/auditorias/{id}` (itens, jobs, relatório) | quem pode ver |
| POST | `/api/auditorias/{id}/audios` (multipart: `audio`, `perguntaId?`, `classificador?`) | auditor dono ou admin, em captura |
| POST | `/api/auditorias/{id}/validar` | auditor dono ou admin |
| DELETE | `/api/auditorias/{id}` | auditor dono ou admin, em captura |
| GET | `/api/jobs/{id}`, `/api/jobs/{id}/audio` | quem pode ver a auditoria |

## Regras da nota

`Dominio/Pontuacao.cs` repete as regras de `worker/app/pontuacao.py`: "Não se aplica" e itens sem áudio ficam
fora do total possível, vale o último áudio de cada item e status não permitido para o item não conta.
Se a regra mudar, mude nos dois lugares (o `enqueue relatorio` da CLI usa a versão Python).

## Configuração

| Chave | Padrão | Observação |
|---|---|---|
| `Jwt:Chave` | só em `appsettings.Development.json` | Obrigatória, mín. 32 caracteres. Em produção, use variável de ambiente `Jwt__Chave` |
| `ConnectionStrings:Postgres` | localhost:5432 | Só usada no modo `worker` |
| `DataDir` | `../data` | Pasta com `perguntas.json` e `audios/` |
| `MockDir` | `<DataDir>/mock` | Onde fica o estado do mock |
| `Ia:ClassificadorPadrao` | `ollama` | `claude` exige a chave da Anthropic no `.env` do worker |

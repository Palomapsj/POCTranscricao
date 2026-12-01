# Front-end: Auditoria por voz

React 19 + Vite + TypeScript + Tailwind CSS v4, com React Router, TanStack Query e ícones lucide-react.

```powershell
cd web
npm install
npm run dev        # http://localhost:5180 (o /api vai para a API .NET em http://localhost:5080)
```

Para apontar para outra API: crie `web/.env.local` com `API_URL=http://localhost:5081`.

## Telas

| Rota | Tela |
|---|---|
| `/login` | Login (JWT emitido pela API .NET) |
| `/` | Auditorias: indicadores, filtros por status e tabela (cartões no celular). Botão **Nova auditoria** abre o modal cliente → unidade → checklist |
| `/auditorias/:id` | Captura: seções, filtros Todos / Faltam / Respondidos / Revisar, cards dos itens e botão **Segure para gravar** |
| `/auditorias/:id/relatorio` | Nota total e por seção, itens para revisar, avaliados e não avaliados (com botão Imprimir) |
| `/usuarios` | Gestão de usuários (só admin) |

## Como a captura funciona

- **Toque num item** para selecioná-lo: o próximo áudio vai para ele (modo "item informado", o mais preciso).
  Depois do envio, o próximo item sem áudio é selecionado automaticamente.
- **Sem item selecionado**, a IA identifica o item pela fala.
- **Segure o botão** do microfone enquanto fala e solte para enviar (mínimo de 0,7 s). Também dá para enviar
  um arquivo de áudio pelo botão ao lado.
- A tela consulta a API a cada 2 s enquanto há áudio processando.
- **Validar** encerra a captura: a auditoria vai para "Em revisão" (se algum item pede revisão) ou "Concluída".

> O microfone do navegador só funciona em **https** ou **localhost**. Para testar no celular pela rede local,
> é preciso servir o front com https (ex.: plugin `@vitejs/plugin-basic-ssl`).

## Publicação no Vercel (demo com a API local por túnel)

O Vercel hospeda só o front (projeto `auditoria-voz`, https://auditoria-voz.vercel.app). A API roda na máquina
local e fica acessível por um túnel do Cloudflare. O endereço do túnel muda a cada vez que ele sobe, e aí é
preciso publicar de novo:

```powershell
& "C:\Program Files (x86)\cloudflared\cloudflared.exe" tunnel --url http://localhost:5080   # anote o https://....trycloudflare.com
cd web; npx vercel deploy --prod --yes --build-env VITE_API_URL=https://<endereco-do-tunel>
```

A API precisa liberar o domínio no CORS: `$env:Cors__Origens__1 = "https://*.vercel.app"` antes do `dotnet run`.
As senhas dos usuários da demo ficam em `data/mock/senhas.txt` (fora do git).

## Tema

Cores vermelho e preto em variáveis CSS (`src/index.css`), com modo **claro** e **escuro**. O tema começa pelo
do sistema, pode ser trocado pelo botão de sol/lua e fica salvo no navegador.

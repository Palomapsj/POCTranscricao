// Cliente HTTP da API. O token JWT fica no localStorage; um 401 desloga o usuário.

const CHAVE_TOKEN = 'auditoria.token'

// Vazio no dev (o Vite faz proxy de /api). No Vercel, VITE_API_URL aponta para a API (ex.: o túnel https).
const BASE_API = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '')

export class ErroApi extends Error {
  readonly status: number
  constructor(status: number, mensagem: string) {
    super(mensagem)
    this.status = status
  }
}

let aoExpirar: (() => void) | null = null
export function definirAoExpirar(fn: () => void) {
  aoExpirar = fn
}

export function lerToken(): string | null {
  try {
    return localStorage.getItem(CHAVE_TOKEN)
  } catch {
    return null
  }
}

export function salvarToken(token: string | null) {
  try {
    if (token) localStorage.setItem(CHAVE_TOKEN, token)
    else localStorage.removeItem(CHAVE_TOKEN)
  } catch {
    /* navegação privada: o login vale só até recarregar a página */
  }
}

async function requisitar(caminho: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  const token = lerToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json')

  let resp: Response
  try {
    resp = await fetch(`${BASE_API}/api${caminho}`, { ...init, headers })
  } catch {
    throw new ErroApi(0, 'Não foi possível falar com a API. Ela está rodando?')
  }
  if (resp.status === 401 && token) {
    aoExpirar?.()
    throw new ErroApi(401, 'Sua sessão expirou. Entre novamente.')
  }
  if (!resp.ok) {
    let mensagem = `Erro ${resp.status}`
    try {
      const corpo = await resp.json()
      mensagem = corpo.erro ?? corpo.title ?? mensagem
    } catch {
      /* resposta sem JSON */
    }
    throw new ErroApi(resp.status, mensagem)
  }
  return resp
}

export const api = {
  async get<T>(caminho: string): Promise<T> {
    return (await requisitar(caminho)).json()
  },
  async post<T>(caminho: string, corpo?: unknown): Promise<T> {
    const resp = await requisitar(caminho, {
      method: 'POST',
      body: corpo instanceof FormData ? corpo : corpo === undefined ? undefined : JSON.stringify(corpo),
    })
    return resp.status === 204 ? (undefined as T) : resp.json()
  },
  async put<T>(caminho: string, corpo: unknown): Promise<T> {
    return (await requisitar(caminho, { method: 'PUT', body: JSON.stringify(corpo) })).json()
  },
  async delete(caminho: string): Promise<void> {
    await requisitar(caminho, { method: 'DELETE' })
  },
  /** Baixa um arquivo autenticado (ex.: áudio do job) e devolve uma URL local para o <audio>. */
  async blobUrl(caminho: string): Promise<string> {
    const resp = await requisitar(caminho)
    return URL.createObjectURL(await resp.blob())
  },
}

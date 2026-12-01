import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api, definirAoExpirar, lerToken, salvarToken } from './api'
import type { Usuario } from './tipos'

interface AuthCtx {
  usuario: Usuario | null
  carregando: boolean
  entrar: (email: string, senha: string) => Promise<void>
  sair: () => void
}

const Ctx = createContext<AuthCtx | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(null)
  const [carregando, setCarregando] = useState(() => lerToken() !== null)
  const queryClient = useQueryClient()

  const sair = useCallback(() => {
    salvarToken(null)
    setUsuario(null)
    queryClient.clear()
  }, [queryClient])

  useEffect(() => {
    definirAoExpirar(sair)
    if (!lerToken()) return
    api
      .get<Usuario>('/auth/me')
      .then(setUsuario)
      .catch(() => sair())
      .finally(() => setCarregando(false))
  }, [sair])

  const entrar = useCallback(async (email: string, senha: string) => {
    const r = await api.post<{ token: string; usuario: Usuario }>('/auth/login', { email, senha })
    salvarToken(r.token)
    setUsuario(r.usuario)
  }, [])

  const valor = useMemo(() => ({ usuario, carregando, entrar, sair }), [usuario, carregando, entrar, sair])
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>
}

export function useAuth() {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useAuth fora do AuthProvider')
  return ctx
}

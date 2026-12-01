import { useCallback, useState } from 'react'

export type Tema = 'claro' | 'escuro'

function atual(): Tema {
  return document.documentElement.dataset.theme === 'light' ? 'claro' : 'escuro'
}

/** Tema claro/escuro. O valor inicial é aplicado no index.html (preferência salva ou a do sistema). */
export function useTema() {
  const [tema, setTema] = useState<Tema>(atual)
  const alternar = useCallback(() => {
    const novo: Tema = atual() === 'claro' ? 'escuro' : 'claro'
    document.documentElement.dataset.theme = novo === 'claro' ? 'light' : 'dark'
    try {
      localStorage.setItem('auditoria.tema', novo)
    } catch {
      /* sem storage: vale só nesta aba */
    }
    setTema(novo)
  }, [])
  return { tema, alternar }
}

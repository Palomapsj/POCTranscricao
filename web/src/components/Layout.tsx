import { clsx } from 'clsx'
import { ClipboardList, LogOut, Menu, Mic, Moon, Sun, Users, X } from 'lucide-react'
import { useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { iniciais, ROTULO_PERFIL } from '../lib/formato'
import { useTema } from '../lib/tema'
import { BotaoIcone, IconeQuadrado } from './ui'

export function BotaoTema() {
  const { tema, alternar } = useTema()
  return (
    <BotaoIcone rotulo="Alternar modo claro/escuro" onClick={alternar}>
      {tema === 'escuro' ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </BotaoIcone>
  )
}

export function Marca() {
  return (
    <div className="flex items-center gap-2.5">
      <IconeQuadrado className="size-9">
        <Mic className="size-[18px]" />
      </IconeQuadrado>
      <div className="leading-none">
        <div className="titulo whitespace-nowrap text-[15px]">Auditoria por voz</div>
        <div className="mt-1 hidden text-[11px] text-muted sm:block lg:block">Segurança alimentar</div>
      </div>
    </div>
  )
}

function MenuLateral({ aoNavegar }: { aoNavegar?: () => void }) {
  const { usuario } = useAuth()
  const itens = [
    { para: '/', rotulo: 'Auditorias', icone: ClipboardList, fim: false },
    ...(usuario?.perfil === 'admin' ? [{ para: '/usuarios', rotulo: 'Usuários', icone: Users, fim: true }] : []),
  ]
  return (
    <nav className="flex h-full flex-col">
      <div className="px-5 py-5">
        <Marca />
      </div>
      <div className="rotulo px-5 pb-2 pt-3">Menu principal</div>
      <ul className="space-y-1 px-3">
        {itens.map(({ para, rotulo, icone: Icone, fim }) => (
          <li key={para}>
            <NavLink
              to={para}
              end={fim}
              onClick={aoNavegar}
              className={({ isActive }) =>
                clsx(
                  'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors',
                  isActive ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-card2 hover:text-text',
                )
              }
            >
              <Icone className="size-[18px]" />
              {rotulo}
            </NavLink>
          </li>
        ))}
      </ul>
      <div className="mt-auto px-5 py-4 text-[11px] text-muted2">PoC · versão 0.1</div>
    </nav>
  )
}

export function Layout() {
  const { usuario, sair } = useAuth()
  const [menuAberto, setMenuAberto] = useState(false)

  return (
    <div className="min-h-dvh lg:pl-64">
      {/* Menu lateral fixo (desktop) */}
      <aside className="nao-imprimir fixed inset-y-0 left-0 hidden w-64 border-r border-border bg-card lg:block">
        <MenuLateral />
      </aside>

      {/* Menu lateral em gaveta (celular) */}
      {menuAberto && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-overlay" onClick={() => setMenuAberto(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 border-r border-border bg-card">
            <button
              type="button"
              aria-label="Fechar menu"
              onClick={() => setMenuAberto(false)}
              className="absolute right-3 top-5 rounded-lg p-1.5 text-muted hover:bg-card2"
            >
              <X className="size-5" />
            </button>
            <MenuLateral aoNavegar={() => setMenuAberto(false)} />
          </aside>
        </div>
      )}

      <header className="nao-imprimir sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-bg/85 px-4 backdrop-blur sm:px-6">
        <BotaoIcone rotulo="Abrir menu" className="lg:hidden" onClick={() => setMenuAberto(true)}>
          <Menu className="size-4" />
        </BotaoIcone>
        <div className="lg:hidden">
          <Marca />
        </div>
        <div className="ml-auto flex items-center gap-2">
          <BotaoTema />
          {usuario && (
            <div className="flex items-center gap-2.5 rounded-xl border border-border bg-card py-1 pl-1 pr-1 sm:pr-3">
              <span className="flex size-7 items-center justify-center rounded-lg bg-accent-soft text-xs font-bold text-accent">
                {iniciais(usuario.nome)}
              </span>
              <div className="hidden leading-tight sm:block">
                <div className="text-xs font-semibold">{usuario.nome}</div>
                <div className="text-[11px] text-muted">{ROTULO_PERFIL[usuario.perfil]}</div>
              </div>
            </div>
          )}
          <BotaoIcone rotulo="Sair" onClick={sair}>
            <LogOut className="size-4" />
          </BotaoIcone>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:py-8">
        <Outlet />
      </main>
    </div>
  )
}

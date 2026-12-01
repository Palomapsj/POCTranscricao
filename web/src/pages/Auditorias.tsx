import { useQuery } from '@tanstack/react-query'
import { clsx } from 'clsx'
import { ClipboardList, Mic, Plus } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { PilulaNota, SeloAuditoria } from '../components/Status'
import { Botao, Carregando, Cartao, IconeQuadrado, MensagemErro } from '../components/ui'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { formatarDataHora, formatarNota } from '../lib/formato'
import type { AuditoriaResumo, ListaAuditorias, StatusAuditoria } from '../lib/tipos'
import { NovaAuditoriaModal } from './NovaAuditoriaModal'

const FILTROS: { valor: StatusAuditoria | 'todas'; rotulo: string }[] = [
  { valor: 'todas', rotulo: 'Todas' },
  { valor: 'em_captura', rotulo: 'Em captura' },
  { valor: 'em_revisao', rotulo: 'Em revisão' },
  { valor: 'concluida', rotulo: 'Concluídas' },
]

function Indicador({ rotulo, valor }: { rotulo: string; valor: string | number }) {
  return (
    <Cartao className="px-4 py-4 sm:px-5">
      <div className="rotulo">{rotulo}</div>
      <div className="titulo mt-2 text-3xl">{valor}</div>
    </Cartao>
  )
}

function Itens({ a }: { a: AuditoriaResumo }) {
  const faltam = a.totalItens - a.respondidos
  return (
    <div>
      <div className={clsx('font-semibold', faltam > 0 ? 'text-accent' : 'text-success')}>
        {a.respondidos}/{a.totalItens}
      </div>
      <div className="text-[11px] text-muted">
        {faltam > 0 ? `faltam ${faltam}` : 'completo'}
        {a.processando > 0 && ` · ${a.processando} processando`}
      </div>
    </div>
  )
}

export function Auditorias() {
  const { usuario } = useAuth()
  const navegar = useNavigate()
  const [filtro, setFiltro] = useState<StatusAuditoria | 'todas'>('todas')
  const [novaAberta, setNovaAberta] = useState(false)

  const { data, isLoading, error } = useQuery({
    queryKey: ['auditorias'],
    queryFn: () => api.get<ListaAuditorias>('/auditorias'),
    refetchInterval: (q) => (q.state.data?.auditorias.some((a) => a.processando > 0) ? 3000 : false),
  })

  const lista = (data?.auditorias ?? []).filter((a) => filtro === 'todas' || a.status === filtro)
  const podeCriar = usuario?.perfil !== 'revisor'
  const abrir = (id: number) => navegar(`/auditorias/${id}`)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <IconeQuadrado>
          <Mic className="size-5" />
        </IconeQuadrado>
        <div className="mr-auto">
          <h1 className="titulo text-2xl">Auditorias por voz</h1>
          <p className="text-sm text-muted">
            {usuario?.perfil === 'auditor' ? 'Suas auditorias' : 'Todas as auditorias'}
          </p>
        </div>
        {podeCriar && (
          <Botao onClick={() => setNovaAberta(true)}>
            <Plus className="size-4" />
            Nova auditoria
          </Botao>
        )}
      </div>

      {error ? (
        <MensagemErro erro={error} />
      ) : isLoading || !data ? (
        <Carregando />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Indicador rotulo="Auditorias" valor={data.indicadores.auditorias} />
            <Indicador rotulo="Em captura / fila" valor={data.indicadores.emCaptura} />
            <Indicador rotulo="Com itens em aberto" valor={data.indicadores.comItensEmAberto} />
            <Indicador rotulo="Nota média" valor={formatarNota(data.indicadores.notaMedia)} />
          </div>

          <Cartao className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3 sm:px-5">
              <ClipboardList className="size-4 text-muted" />
              <h2 className="text-sm font-semibold">Auditorias</h2>
              <div className="sem-scrollbar -mx-1 flex gap-1 overflow-x-auto px-1 sm:ml-4">
                {FILTROS.map((f) => (
                  <button
                    key={f.valor}
                    type="button"
                    onClick={() => setFiltro(f.valor)}
                    className={clsx(
                      'whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                      filtro === f.valor ? 'bg-accent text-on-accent' : 'text-muted hover:bg-card2 hover:text-text',
                    )}
                  >
                    {f.rotulo}
                  </button>
                ))}
              </div>
              <span className="ml-auto text-xs text-muted">{lista.length} registro(s)</span>
            </div>

            {lista.length === 0 ? (
              <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
                <p className="text-sm text-muted">
                  {data.auditorias.length === 0 ? 'Nenhuma auditoria ainda.' : 'Nenhuma auditoria com este status.'}
                </p>
                {podeCriar && data.auditorias.length === 0 && (
                  <Botao onClick={() => setNovaAberta(true)}>
                    <Plus className="size-4" />
                    Começar a primeira
                  </Botao>
                )}
              </div>
            ) : (
              <>
                {/* Tabela (desktop) */}
                <div className="hidden overflow-x-auto xl:block">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border text-left">
                        {['Unidade', 'Cliente', 'Checklist', 'Auditor', 'Itens', 'Nota', 'Status', 'Criada em'].map((h) => (
                          <th key={h} className="rotulo whitespace-nowrap px-5 py-3 font-semibold">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {lista.map((a) => (
                        <tr
                          key={a.id}
                          onClick={() => abrir(a.id)}
                          className="cursor-pointer border-b border-border last:border-0 hover:bg-card2"
                        >
                          <td className="max-w-56 px-5 py-3.5">
                            <div className="truncate font-semibold">{a.unidade.nome}</div>
                          </td>
                          <td className="whitespace-nowrap px-5 py-3.5 text-muted">{a.cliente.nome}</td>
                          <td className="max-w-64 px-5 py-3.5">
                            <div className="truncate text-muted" title={a.checklist.nome}>
                              {a.checklist.nome}
                            </div>
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="whitespace-nowrap">{a.auditor.nome}</div>
                            {a.auditor.crn && <div className="text-[11px] text-muted">{a.auditor.crn}</div>}
                          </td>
                          <td className="px-5 py-3.5">
                            <Itens a={a} />
                          </td>
                          <td className="px-5 py-3.5">
                            <PilulaNota nota={a.nota} />
                          </td>
                          <td className="px-5 py-3.5">
                            <SeloAuditoria status={a.status} />
                          </td>
                          <td className="whitespace-nowrap px-5 py-3.5 text-muted">{formatarDataHora(a.criadaEm)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Cartões (celular) */}
                <ul className="divide-y divide-border xl:hidden">
                  {lista.map((a) => (
                    <li key={a.id}>
                      <button
                        type="button"
                        onClick={() => abrir(a.id)}
                        className="flex w-full flex-col gap-3 px-4 py-4 text-left hover:bg-card2"
                      >
                        <div className="flex w-full items-start gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-semibold">{a.unidade.nome}</div>
                            <div className="truncate text-xs text-muted">
                              {a.cliente.nome} · {formatarDataHora(a.criadaEm)}
                            </div>
                          </div>
                          <SeloAuditoria status={a.status} />
                        </div>
                        <div className="flex w-full items-end justify-between text-sm">
                          <Itens a={a} />
                          <div className="text-right text-xs text-muted">{a.auditor.nome}</div>
                          <PilulaNota nota={a.nota} />
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Cartao>
        </>
      )}

      <NovaAuditoriaModal aberto={novaAberta} aoFechar={() => setNovaAberta(false)} />
    </div>
  )
}

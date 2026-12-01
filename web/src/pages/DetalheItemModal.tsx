import { clsx } from 'clsx'
import { AlertTriangle, Loader2, Mic, RotateCcw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { SeloStatusItem } from '../components/Status'
import { Botao, Modal, Selo } from '../components/ui'
import { api } from '../lib/api'
import { formatarDataHora, ROTULO_STATUS } from '../lib/formato'
import type { ItemChecklist, Job } from '../lib/tipos'

function PlayerAudio({ jobId }: { jobId: number }) {
  const [url, setUrl] = useState<string | null>(null)
  const [falhou, setFalhou] = useState(false)
  useEffect(() => {
    let ativo = true
    let criada: string | null = null
    setUrl(null)
    setFalhou(false)
    api
      .blobUrl(`/jobs/${jobId}/audio`)
      .then((u) => {
        criada = u
        if (ativo) setUrl(u)
        else URL.revokeObjectURL(u)
      })
      .catch(() => ativo && setFalhou(true))
    return () => {
      ativo = false
      if (criada) URL.revokeObjectURL(criada)
    }
  }, [jobId])
  if (falhou) return <p className="text-xs text-muted">Arquivo de áudio indisponível.</p>
  if (!url) return <Loader2 className="size-4 animate-spin text-muted" />
  return <audio controls src={url} className="h-10 w-full" />
}

function Bloco({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="rotulo mb-1">{rotulo}</div>
      <div className="text-sm leading-relaxed">{children}</div>
    </div>
  )
}

/**
 * Detalhe de um item (ou de um áudio sem item): resultado da IA, transcrição, áudio e histórico de tentativas.
 * `jobs` vem do mais antigo para o mais novo; o mais novo abre selecionado.
 */
export function DetalheItemModal({
  item,
  jobs,
  aberto,
  aoFechar,
  aoRegravar,
}: {
  item: ItemChecklist | null
  jobs: Job[]
  aberto: boolean
  aoFechar: () => void
  aoRegravar?: () => void
}) {
  const [selecionado, setSelecionado] = useState<number | null>(null)
  const recentes = [...jobs].reverse()
  const job = recentes.find((j) => j.id === selecionado) ?? recentes[0]

  useEffect(() => {
    if (!aberto) setSelecionado(null)
  }, [aberto])

  const it = job?.resultado?.item
  const metricas = job?.resultado?.metricas

  return (
    <Modal
      aberto={aberto}
      aoFechar={aoFechar}
      largura="max-w-2xl"
      titulo={item ? `Item ${item.id}` : `Áudio #${job?.id ?? ''}`}
      rodape={
        aoRegravar && (
          <Botao variante="secundario" onClick={aoRegravar} className="w-full sm:w-auto">
            <RotateCcw className="size-4" />
            Regravar este item
          </Botao>
        )
      }
    >
      <div className="space-y-5">
        {item && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              <span>{item.secao}</span>
              {item.critico && <Selo tom="perigo">Crítico · {item.maximo} pts</Selo>}
            </div>
            <p className="text-base font-semibold">{item.texto}</p>
            {item.criterio && <p className="text-sm text-muted">Critério: {item.criterio}</p>}
            <p className="text-xs text-muted">
              Opções:{' '}
              {item.opcoes
                .map((o) => (o === 'nao_se_aplica' ? ROTULO_STATUS[o] : `${ROTULO_STATUS[o]} (${item.pontos[o]} pts)`))
                .join(' · ')}
            </p>
          </div>
        )}

        {!job ? (
          <p className="text-sm text-muted">Nenhum áudio gravado para este item.</p>
        ) : (
          <div className="space-y-4 rounded-2xl border border-border bg-card2 p-4">
            <div className="flex flex-wrap items-center gap-2">
              {job.emAndamento ? (
                <Selo tom="info">
                  <Loader2 className="size-3.5 animate-spin" />
                  {job.status === 'pendente' ? 'Na fila' : 'Processando'}
                </Selo>
              ) : job.status === 'erro' ? (
                <Selo tom="perigo">Erro no processamento</Selo>
              ) : it?.status ? (
                <SeloStatusItem status={it.status} />
              ) : (
                <Selo tom="aviso">Sem item identificado</Selo>
              )}
              {it && it.pontos != null && item && (
                <span className="text-sm font-semibold">
                  {it.pontos} de {item.maximo} pts
                </span>
              )}
              {it?.confianca != null && (
                <span className="text-xs text-muted">confiança {Math.round(it.confianca * 100)}%</span>
              )}
              <span className="ml-auto text-xs text-muted">
                {job.resultado?.perguntaInformada === false || !job.perguntaId ? 'item identificado pela IA · ' : ''}
                {job.classificador}
              </span>
            </div>

            {it?.revisar && (
              <div className="flex gap-2 rounded-xl border border-warning/40 bg-warning-soft px-3 py-2.5 text-sm">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
                <div>
                  <div className="font-semibold">Precisa de revisão humana</div>
                  <div className="text-muted">{it.motivosRevisao.join('; ')}</div>
                </div>
              </div>
            )}

            {job.status === 'erro' && job.erro && (
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-xl bg-bg p-3 text-xs text-muted">
                {job.erro}
              </pre>
            )}

            {it?.comentario && <Bloco rotulo="Comentário">{it.comentario}</Bloco>}
            {it?.evidencia && <Bloco rotulo="Evidência na fala">“{it.evidencia}”</Bloco>}
            {job.transcricao && (
              <Bloco rotulo="Transcrição">
                <span className="text-muted">{job.transcricao}</span>
              </Bloco>
            )}

            <div>
              <div className="rotulo mb-1.5">Áudio</div>
              <PlayerAudio jobId={job.id} />
            </div>

            {metricas && (
              <p className="text-[11px] text-muted2">
                {Object.entries(metricas)
                  .filter(([, v]) => v !== null && v !== '')
                  .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`)
                  .join(' · ')}
              </p>
            )}
          </div>
        )}

        {recentes.length > 1 && (
          <div>
            <div className="rotulo mb-2">Tentativas ({recentes.length}) · vale o último áudio concluído</div>
            <ul className="space-y-1">
              {recentes.map((j) => (
                <li key={j.id}>
                  <button
                    type="button"
                    onClick={() => setSelecionado(j.id)}
                    className={clsx(
                      'flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm',
                      j.id === job?.id ? 'bg-accent-soft text-accent' : 'hover:bg-card2',
                    )}
                  >
                    <Mic className="size-4 shrink-0" />
                    <span className="flex-1">Áudio #{j.id}</span>
                    <span className="text-xs text-muted">{formatarDataHora(j.criadoEm)}</span>
                    <span className="w-28 text-right text-xs">
                      {j.resultado?.item?.status ? ROTULO_STATUS[j.resultado.item.status] : j.status}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  )
}

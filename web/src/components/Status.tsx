import { AlertTriangle, Check, CircleSlash, Loader2, Minus, X } from 'lucide-react'
import { ROTULO_AUDITORIA, ROTULO_STATUS } from '../lib/formato'
import type { SituacaoItem, StatusAuditoria, StatusItem } from '../lib/tipos'
import { Selo, type Tom } from './ui'

export const TOM_STATUS: Record<StatusItem, Tom> = {
  conforme: 'sucesso',
  parcial: 'aviso',
  nao_conforme: 'perigo',
  nao_se_aplica: 'neutro',
}

const ICONE_STATUS: Record<StatusItem, typeof Check> = {
  conforme: Check,
  parcial: Minus,
  nao_conforme: X,
  nao_se_aplica: CircleSlash,
}

export function SeloStatusItem({ status }: { status: StatusItem }) {
  const Icone = ICONE_STATUS[status]
  return (
    <Selo tom={TOM_STATUS[status]}>
      <Icone className="size-3.5" />
      {ROTULO_STATUS[status]}
    </Selo>
  )
}

/** Situação de um item na captura: processando, erro, sem item válido ou o status respondido. */
export function SeloSituacao({ situacao }: { situacao: SituacaoItem | undefined }) {
  if (!situacao) return <Selo>Não avaliado</Selo>
  const job = situacao.ultimoJob
  if (job.emAndamento)
    return (
      <Selo tom="info">
        <Loader2 className="size-3.5 animate-spin" />
        {job.status === 'pendente' ? 'Na fila' : 'Processando'}
      </Selo>
    )
  if (job.status === 'erro')
    return (
      <Selo tom="perigo">
        <AlertTriangle className="size-3.5" />
        Erro
      </Selo>
    )
  return (
    <span className="flex flex-wrap items-center justify-end gap-1.5">
      {situacao.revisar && (
        <Selo tom="aviso">
          <AlertTriangle className="size-3.5" />
          Revisar
        </Selo>
      )}
      {situacao.status ? <SeloStatusItem status={situacao.status} /> : <Selo tom="aviso">Status inválido</Selo>}
    </span>
  )
}

const TOM_AUDITORIA: Record<StatusAuditoria, Tom> = {
  em_captura: 'info',
  em_revisao: 'aviso',
  concluida: 'sucesso',
}

export function SeloAuditoria({ status }: { status: StatusAuditoria }) {
  return <Selo tom={TOM_AUDITORIA[status]}>{ROTULO_AUDITORIA[status]}</Selo>
}

/** Nota em pílula; cor pela faixa (≥ 85% verde, ≥ 70% âmbar, abaixo vermelho). */
export function PilulaNota({ nota }: { nota: number | null }) {
  if (nota == null) return <Selo>—</Selo>
  const tom: Tom = nota >= 85 ? 'sucesso' : nota >= 70 ? 'aviso' : 'perigo'
  return <Selo tom={tom}>{nota.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%</Selo>
}

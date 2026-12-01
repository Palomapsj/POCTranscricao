import type { Perfil, StatusAuditoria, StatusItem } from './tipos'

export const ROTULO_STATUS: Record<StatusItem, string> = {
  nao_conforme: 'Não conforme',
  parcial: 'Parcial',
  conforme: 'Conforme',
  nao_se_aplica: 'Não se aplica',
}

export const ROTULO_AUDITORIA: Record<StatusAuditoria, string> = {
  em_captura: 'Em captura',
  em_revisao: 'Em revisão',
  concluida: 'Concluída',
}

export const ROTULO_PERFIL: Record<Perfil, string> = {
  auditor: 'Auditor',
  revisor: 'Revisor',
  admin: 'Admin',
}

const dataHora = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})

export function formatarDataHora(iso: string | null | undefined) {
  return iso ? dataHora.format(new Date(iso)).replace(' ', ' ') : '—'
}

export function formatarNota(nota: number | null | undefined) {
  return nota == null ? '—' : `${nota.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`
}

export function formatarNumero(n: number) {
  return n.toLocaleString('pt-BR')
}

/** "1. Instalações" → "Instalações" (para abas curtas). */
export function nomeCurtoSecao(secao: string) {
  return secao.replace(/^\d+\.\s*/, '')
}

export function iniciais(nome: string) {
  const partes = nome.trim().split(/\s+/)
  return ((partes[0]?.[0] ?? '') + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase()
}

/** Ordena ids "1.2" < "1.10" < "2.1". */
export function compararIds(a: string, b: string) {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return d
  }
  return 0
}

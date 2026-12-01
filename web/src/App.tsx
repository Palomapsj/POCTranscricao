import type { ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Layout } from './components/Layout'
import { Carregando } from './components/ui'
import { useAuth } from './lib/auth'
import type { Perfil } from './lib/tipos'
import { Auditorias } from './pages/Auditorias'
import { Captura } from './pages/Captura'
import { Login } from './pages/Login'
import { RelatorioPagina } from './pages/Relatorio'
import { Usuarios } from './pages/Usuarios'

function Protegido({ perfis, children }: { perfis?: Perfil[]; children: ReactNode }) {
  const { usuario, carregando } = useAuth()
  const local = useLocation()
  if (carregando) return <Carregando />
  if (!usuario) return <Navigate to="/login" replace state={{ de: local.pathname }} />
  if (perfis && !perfis.includes(usuario.perfil)) return <Navigate to="/" replace />
  return children
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        element={
          <Protegido>
            <Layout />
          </Protegido>
        }
      >
        <Route index element={<Auditorias />} />
        <Route path="auditorias/:id" element={<Captura />} />
        <Route path="auditorias/:id/relatorio" element={<RelatorioPagina />} />
        <Route
          path="usuarios"
          element={
            <Protegido perfis={['admin']}>
              <Usuarios />
            </Protegido>
          }
        />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

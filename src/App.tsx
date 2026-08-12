import { Routes, Route, Navigate, NavLink } from 'react-router'
import { TodayPage } from './pages/TodayPage'
import { GoalPage } from './pages/GoalPage'
import { RhythmsPage } from './pages/RhythmsPage'

function App() {
  return (
    <>
      <div className="main" style={{ paddingBottom: 0 }}>
        <nav className="tabs">
          <NavLink to="/" end className={({ isActive }) => (isActive ? 'on' : '')}>
            Сегодня
          </NavLink>
          <NavLink to="/goal" className={({ isActive }) => (isActive ? 'on' : '')}>
            Цель
          </NavLink>
          <NavLink to="/rhythms" className={({ isActive }) => (isActive ? 'on' : '')}>
            Режим дня
          </NavLink>
        </nav>
      </div>
      <Routes>
        <Route path="/" element={<TodayPage />} />
        <Route path="/goal" element={<GoalPage />} />
        <Route path="/goal/:id" element={<GoalPage />} />
        <Route path="/rhythms" element={<RhythmsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  )
}

export default App

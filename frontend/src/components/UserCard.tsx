import { useEffect, useState } from 'react'
import './UserCard.css'
import { useCatalog } from '../catalog'
import { levelLabel, startLabel } from '../levels'
import { getCurrentUser } from '../tgUser'
import { getMyProfile } from '../api'
import type { ProfileData, Unlock, Access } from '../api'

export default function UserCard({ onClick }: { onClick?: () => void }) {
  const tg = getCurrentUser()

  // Сохранённый профиль (имя/аватар отражаются здесь после редактирования).
  const [profile, setProfile] = useState<ProfileData | null>(null)
  const [unlock, setUnlock] = useState<Unlock | null>(null)
  const [access, setAccess] = useState<Access | null>(null)
  const catalog = useCatalog()
  useEffect(() => {
    let alive = true
    getMyProfile()
      .then(({ profile, unlock, access }) => { if (alive) { setProfile(profile); setUnlock(unlock); setAccess(access) } })
      .catch(() => { /* сервер недоступен — показываем Telegram/мок */ })
    return () => { alive = false }
  }, [])

  const firstName = profile?.firstName || tg.firstName
  const lastName = profile?.lastName || tg.lastName
  const avatar = profile?.avatar || tg.avatar
  const initials = `${firstName[0] ?? ''}${lastName[0] ?? ''}` || 'AP'
  // Статус растёт с месяцами в клубе: 1 мес — «Практик», 2 — «Опытный практик», 3 — «Системный трейдер» и т. д.
  // (названия из каталога уровней, месяц считается от даты начала доступа + ручная правка админа).
  const cur = unlock?.current ?? 0
  const status = cur > 0 ? levelLabel(cur, catalog.levels[cur - 1]) : startLabel(unlock?.activatedAt)

  return (
    <button className="user-card card" onClick={onClick}>
      <div className="uc-avatar">
        {avatar ? <img src={avatar} alt="" /> : <span>{initials}</span>}
      </div>
      <div className="uc-info">
        <div className="uc-name">{firstName} {lastName}</div>
        <div className="uc-meta">
          <span className="uc-plan">{status}</span>
          {access?.until && <span className="uc-dim">· до {new Date(access.until).toLocaleDateString('ru-RU')}</span>}
        </div>
      </div>
      <span className="uc-chevron">›</span>
    </button>
  )
}

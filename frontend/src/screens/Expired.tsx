import './Onboarding.css'
import { supportLink } from '../api'
import { openLink } from '../mock'

// Экран закрытого доступа: срок (accessUntil) истёк → дальше приложение не открывается.
export default function Expired({ until }: { until: number | null }) {
  const date = until ? new Date(until).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }) : ''
  return (
    <div className="ob">
      <div className="ob-body">
        <div className="ob-step ob-center">
          <img className="ob-logo" src="/logo.png" alt="AP Crypto Club" />
          <h1 className="ob-title">Доступ к клубу закончился</h1>
          <p className="ob-sub">
            {date ? `Срок доступа истёк ${date} ` : ''}Чтобы продолжить пользоваться приложением, продли участие в клубе.
          </p>
        </div>
        <div className="ob-foot">
          {supportLink
            ? <button className="ob-btn" onClick={() => openLink(supportLink)}>Продлить доступ</button>
            : <p className="ob-sub" style={{ margin: 0 }}>Напиши в поддержку клуба, чтобы продлить доступ.</p>}
        </div>
      </div>
    </div>
  )
}

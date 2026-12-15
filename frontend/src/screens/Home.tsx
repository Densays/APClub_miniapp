import './Home.css'
import Header from '../components/Header'
import UserCard from '../components/UserCard'
import Calendar from '../components/Calendar'
import Countdown from '../components/Countdown'
import { BuddyButton } from '../components/Cards'
import Tiles from '../components/Tiles'
import Community from '../components/Community'
import Arbix from '../components/Arbix'
import MyNumbers from '../components/MyNumbers'
import { getNextMeetingInfo, LINKS, openLink, downloadRules } from '../mock'

export default function Home({
  onOpenProfile,
  onOpenBuddy,
  onOpenReview,
}: {
  onOpenProfile?: () => void
  onOpenBuddy?: () => void
  onOpenReview?: () => void
}) {
  const nextMeeting = getNextMeetingInfo()
  return (
    <div className="home">
      <Header title="APClub" />

      <div className="home-body">
        <div className="home-top-row">
          <img className="home-logo" src="/logo.png" alt="AP Crypto Club" />
          <button className="onboarding-btn" onClick={downloadRules} aria-label="Скачать правила клуба">
            <span className="onboarding-icon">📜</span>
            <span>ПРАВИЛА</span>
          </button>
        </div>

        <div className="home-cols">
        <div className="home-col">
        <UserCard onClick={onOpenProfile} />

        <MyNumbers />

        <Arbix onClick={() => openLink(LINKS.arbix)} />
        </div>

        <div className="home-col">
        <Calendar date={new Date()} />

        <div className="home-meeting-row">
          <Countdown to={nextMeeting.time} label={nextMeeting.label} />
          <BuddyButton onClick={onOpenBuddy} />
        </div>

        <button className="home-review-btn" onClick={onOpenReview}>
          🎥 Подготовиться к разбору
        </button>

        <Tiles />
        </div>
        </div>

        <Community onChat={() => openLink(LINKS.chat)} />
      </div>
    </div>
  )
}

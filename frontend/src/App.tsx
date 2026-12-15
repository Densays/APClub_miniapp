import { useEffect, useRef, useState } from 'react'
import { recordLaunch, getMyProfile, type ProfileData } from './api'
import Onboarding from './screens/Onboarding'
import Expired from './screens/Expired'
import Home from './screens/Home'
import Profile from './screens/Profile'
import EditProfile from './screens/EditProfile'
import Community from './screens/Community'
import MemberProfile from './screens/MemberProfile'
import Achievements from './screens/Achievements'
import Buddy from './screens/Buddy'
import Showcase from './screens/Showcase'
import Admin from './screens/Admin'
import ArbixJournal from './screens/ArbixJournal'
import Review from './screens/Review'
import BottomNav from './components/BottomNav'
import Spinner from './components/Spinner'

type Screen = 'home' | 'profile' | 'edit' | 'community' | 'member' | 'achievements' | 'networking' | 'showcase' | 'admin' | 'arbix-journal' | 'review'

export default function App() {
  const [tab, setTab] = useState('home')
  const [screen, setScreen] = useState<Screen>('home')
  const [memberId, setMemberId] = useState<string | null>(null)
  const [memberBack, setMemberBack] = useState<Screen>('community')

  // Гейт входа: 'loading' → проверяем регистрацию и срок доступа; 'expired' → доступ закончился; 'register' → онбординг (опрос по шагам); 'ready' → приложение.
  const [gate, setGate] = useState<'loading' | 'register' | 'complete' | 'expired' | 'ready'>('loading')
  const [expiredAt, setExpiredAt] = useState<number | null>(null)
  const [initProfile, setInitProfile] = useState<ProfileData | null>(null)

  // Один запуск на загрузку приложения (guard от двойного вызова в StrictMode).
  const launched = useRef(false)
  useEffect(() => {
    if (launched.current) return
    launched.current = true
    recordLaunch()
    getMyProfile()
      .then(({ profile, registered, access, isAdmin }) => {
        setInitProfile(profile)
        // Срок доступа истёк → приложение закрыто (админы заходят всегда).
        if (registered && !access.active && !isAdmin) { setExpiredAt(access.until); setGate('expired'); return }
        // Уже зарегистрирован, но анкета не заполнена (старые резиденты) — один раз дозаполнить.
        // Анкета обязательна для всех: пустые поля → онбординг-дозаполнение при каждом входе, пока не заполнит.
        const surveyDone = Boolean(profile.firstName && profile.lastName && profile.birthDate && profile.city && profile.experience
          && profile.directions && profile.winrate && profile.capital && profile.income3m && profile.role)
        setGate(!registered ? 'register' : surveyDone ? 'ready' : 'complete')
      })
      .catch(() => setGate('ready')) // при сбое не запираем вход
  }, [])

  const openMember = (id: string, from: Screen) => {
    setMemberId(id)
    setMemberBack(from)
    setScreen('member')
  }

  function renderScreen() {
    if (screen === 'edit') {
      return (
        <EditProfile
          onBack={() => setScreen('profile')}
          onSaved={() => setScreen('profile')}
        />
      )
    }
    if (screen === 'achievements') {
      return <Achievements onBack={() => setScreen('profile')} />
    }
    if (screen === 'review') {
      return <Review onBack={() => setScreen('home')} />
    }
    if (screen === 'arbix-journal') {
      return <ArbixJournal onBack={() => setScreen('home')} />
    }
    if (screen === 'showcase') {
      return <Showcase onBack={() => setScreen(tab === 'community' ? 'community' : 'profile')} onOpenReview={() => setScreen('review')} />
    }
    if (screen === 'admin') {
      return <Admin onBack={() => setScreen('profile')} />
    }
    if (screen === 'profile') {
      return (
        <Profile
          onBack={() => setScreen('home')}
          onEdit={() => setScreen('edit')}
          onOpenAchievements={() => setScreen('achievements')}
          onOpenLeaderboard={() => setScreen('showcase')}
          onOpenAdmin={() => setScreen('admin')}
        />
      )
    }
    if (screen === 'member' && memberId) {
      return <MemberProfile userId={memberId} onBack={() => setScreen(memberBack)} />
    }
    if (screen === 'community') {
      return (
        <Community
          onOpenMember={(id) => openMember(id, 'community')}
          onOpenLeaderboard={() => setScreen('showcase')}
        />
      )
    }
    if (screen === 'networking') {
      return <Buddy onBack={() => { setTab('home'); setScreen('home') }} onOpenMember={(id) => openMember(id, 'networking')} />
    }
    return (
      <Home
        onOpenProfile={() => setScreen('profile')}
        onOpenBuddy={() => { setTab('networking'); setScreen('networking') }}
        onOpenReview={() => setScreen('review')}
      />
    )
  }

  if (gate === 'loading') {
    return <Spinner full />
  }
  if (gate === 'expired') {
    return <Expired until={expiredAt} />
  }
  if (gate === 'complete') {
    return <Onboarding mode="complete" initial={initProfile} onDone={() => setGate('ready')} />
  }
  if (gate === 'register') {
    return <Onboarding initial={initProfile} onDone={() => setGate('ready')} />
  }

  return (
    <>
      {renderScreen()}
      <BottomNav
        active={tab}
        onSelect={(id) => {
          setTab(id)
          setScreen(id === 'community' ? 'community' : id === 'networking' ? 'networking' : 'home')
        }}
      />
    </>
  )
}

import { useState } from 'react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router'
import logo from '../assets/sj-logo.webp'
import { Leaves } from '../components/Ornament.jsx'
import { useAuth } from './auth.js'
import { navItems } from './featureRoutes.js'
import { groupNav, visibleNavItems } from './navSections.js'

export default function Layout() {
  const [menuOpen, setMenuOpen] = useState(false)
  const { isSample, fullName, role, signOut } = useAuth()
  const groups = groupNav(visibleNavItems(navItems, role))

  const navigate = useNavigate()

  const handleSignOut = async () => {
    try {
      await signOut()
      navigate('/', { replace: true })
    } catch (error) {
      console.error('Sign-out failed:', error)
    window.alert('Unable to sign out. Please try again.')
    }
  }

  return (
    <div className="app-shell">
      <aside className="app-sidebar">
        <div className="app-brand">
          <Link to="/" className="app-wordmark" aria-label="SJ Perfume Trading home">
            <img src={logo} alt="" className="app-logo" width="512" height="512" />
            <span className="app-wordmark-text" aria-hidden="true">
              <span className="app-wordmark-band">SJ PERFUME</span>
              <span className="app-wordmark-sub">trading</span>
            </span>
          </Link>
          <button
            type="button"
            className="app-menu-button"
            aria-expanded={menuOpen}
            aria-controls="main-nav"
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? 'Close' : 'Menu'}
          </button>
        </div>
        <nav id="main-nav" aria-label="Main" className="app-nav" data-open={menuOpen}>
          {!isSample && (
            <div className="app-user">
              <p>
                {fullName} <span className="app-user-role">{role === 'owner' ? 'Owner' : 'Staff'}</span>
              </p>
              <button type="button" className="app-signout" onClick={handleSignOut}>
                Sign out
              </button>
            </div>
          )}
          {groups.map((group) => (
            <div key={group.title} className="app-nav-section">
              <p className="app-nav-title">{group.title}</p>
              <ul>
                {group.items.map(({ path, label }) => (
                  <li key={path}>
                    <NavLink to={path} end={path === '/'} onClick={() => setMenuOpen(false)}>
                      {label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </aside>
      <Leaves className="app-leaves app-leaves-top" />
      <Leaves className="app-leaves app-leaves-bottom" />
      <main className="app-main">
        <Outlet />
      </main>
    </div>
  )
}

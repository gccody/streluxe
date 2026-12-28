import type { ReactNode } from "react";
import { activeProfile } from "../core/store";
import { Gel, ProfileMenu } from "../pages/Profiles";

import { Hero } from "../components/Hero";
import type { TitleSummary } from "../../shared/types";

export interface AppProps {
  featured?: TitleSummary[] | null;
  active?: string;
  layout: "rows" | "grid" | "bare";
  children?: ReactNode;
  subhead?: ReactNode;
}

export function App({ active, layout, children, subhead, featured }: AppProps) {
  const profile = activeProfile();
  return (
    <>
      <a className="skip-link" href="#content">
        Skip to content
      </a>
      <header id="site-header" className="site-header">
        <div className="header-inner">
          <a className="brand" href="/" aria-label="Streluxe home">
            STRELUXE
          </a>
          <nav className="main-nav" aria-label="Main">
            <a href="/" data-route="home" aria-current={active === "home" ? "page" : undefined}>
              <svg className="nav-icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                <path fill="currentColor" d="M12 3 3 10.5V21h6.5v-6h5v6H21V10.5z" />
              </svg>
              <span className="nav-label" data-label="Home">
                Home
              </span>
            </a>
            <a href="/movies" data-route="movies" aria-current={active === "movies" ? "page" : undefined}>
              <svg className="nav-icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                <path
                  fill="currentColor"
                  fillRule="evenodd"
                  d="M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zm1 2v2h2V6zm0 5v2h2v-2zm0 5v2h2v-2zM17 6v2h2V6zm0 5v2h2v-2zm0 5v2h2v-2zM9 6v5h6V6zm0 7v5h6v-5z"
                />
              </svg>
              <span className="nav-label" data-label="Movies">
                Movies
              </span>
            </a>
            <a href="/tv" data-route="tv" aria-current={active === "tv" ? "page" : undefined}>
              <svg className="nav-icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                <path
                  fill="currentColor"
                  fillRule="evenodd"
                  d="M3 5h18a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-6v2H9v-2H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm1 2v9h16V7z"
                />
              </svg>
              <span className="nav-label" data-label="TV Shows">
                TV<span className="nav-rest"> Shows</span>
              </span>
            </a>
            <a href="/new" data-route="new" aria-current={active === "new" ? "page" : undefined}>
              <svg className="nav-icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                <path
                  fill="currentColor"
                  fillRule="evenodd"
                  d="M13.5.7s.7 2.6.7 4.8c0 2-1.3 3.7-3.4 3.7-2 0-3.6-1.7-3.6-3.7v-.4A13.6 13.6 0 0 0 4 14a8 8 0 1 0 16 0c0-5.4-2.6-10.2-6.5-13.3zM11.7 19a3.2 3.2 0 0 1-3.2-3.1c0-1.7 1-2.8 2.8-3.2 1.8-.3 3.6-1.2 4.6-2.5.4 1.3.6 2.6.6 4a4.8 4.8 0 0 1-4.8 4.8z"
                />
              </svg>
              <span className="nav-label" data-label="New &amp; Popular">
                New<span className="nav-rest"> &amp; Popular</span>
              </span>
            </a>
            <a href="/my-list" data-route="my-list" aria-current={active === "my-list" ? "page" : undefined}>
              <svg className="nav-icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                <path fill="currentColor" d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z" />
              </svg>
              <span className="nav-label" data-label="My List">
                My List
              </span>
            </a>
          </nav>
          <div className="header-actions">
            <form id="search-form" className="search-form" role="search" aria-label="Search titles">
              <button
                id="search-toggle"
                className="icon-btn"
                type="button"
                title="Search"
                aria-label="Search"
                aria-expanded="false"
                aria-controls="search-input"
              >
                <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    fillRule="evenodd"
                    d="M15.5 14h-.8l-.3-.3A6.5 6.5 0 1 0 13 15.2l.3.3v.8l5 5 1.5-1.5zm-6 0a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9z"
                  />
                </svg>
              </button>
              <input
                id="search-input"
                type="search"
                name="q"
                placeholder="Titles, people or genres"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck="false"
                enterKeyHint="search"
                aria-label="Search titles or genres"
              />
            </form>
            <button
              id="profile-button"
              className="profile-btn"
              type="button"
              popoverTarget="profile-menu"
              aria-label={`Profile: ${profile.name}`}
            >
              <Gel profile={profile} />
            </button>
          </div>
        </div>
        <div id="profile-menu" className="menu" popover="auto">
          <ProfileMenu />
        </div>
      </header>

      <main id="main">
        <div id="subhead" className="subhead" hidden={!subhead}>
          {subhead}
        </div>
        <Hero items={featured} />
        <div
          id="content"
          className={layout === "bare" ? "content content--grid content--bare" : `content content--${layout}`}
          tabIndex={-1}
        >
          {children}
        </div>
      </main>

      <footer className="site-footer">
        <nav aria-label="Footer">
          <a href="/">Home</a>
          <a href="/movies">Movies</a>
          <a href="/tv">TV Shows</a>
          <a href="/new">New &amp; Popular</a>
          <a href="/my-list">My List</a>
          <a href="/settings">Settings</a>
        </nav>
        <p>
          Titles, artwork and ratings come from TMDB, and where-to-watch information from JustWatch. This
          product uses the TMDB API but is not endorsed or certified by TMDB.
        </p>
        <p>Stream availability depends on the configured sources and varies by region.</p>
      </footer>
    </>
  );
}

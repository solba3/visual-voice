// Share page: the light and dark mode buttons.
// The choice is remembered in this browser.
const THEME_KEY = 'theme';

function savedTheme() {
  try {
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light'; // storage blocked: start in light mode
  }
}

// Sets the colours, and fills in the icon of the chosen button.
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelectorAll('.theme-button').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.themeChoice === theme));
  });
}

// This file loads in <head>, so a saved dark mode applies before the page
// first shows, without a white flash.
applyTheme(savedTheme());

document.addEventListener('DOMContentLoaded', () => {
  applyTheme(document.documentElement.dataset.theme); // the buttons exist now

  document.querySelectorAll('.theme-button').forEach((button) => {
    button.addEventListener('click', () => {
      const theme = button.dataset.themeChoice;
      applyTheme(theme);
      try {
        localStorage.setItem(THEME_KEY, theme);
      } catch {
        // storage blocked: the choice just isn't remembered
      }
    });
  });
});

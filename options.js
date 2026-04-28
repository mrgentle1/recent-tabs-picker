const blurCheckbox = document.getElementById('backdropBlur');
const maxRecentSelect = document.getElementById('maxRecent');

const ALLOWED_MAX_RECENT = [3, 5, 7, 10];

chrome.storage.local.get({ backdropBlur: true, maxRecent: 5 }).then(({ backdropBlur, maxRecent }) => {
  blurCheckbox.checked = backdropBlur;
  const value = ALLOWED_MAX_RECENT.includes(maxRecent) ? maxRecent : 5;
  maxRecentSelect.value = String(value);
});

blurCheckbox.addEventListener('change', () => {
  chrome.storage.local.set({ backdropBlur: blurCheckbox.checked });
});

maxRecentSelect.addEventListener('change', () => {
  const value = parseInt(maxRecentSelect.value, 10);
  if (ALLOWED_MAX_RECENT.includes(value)) {
    chrome.storage.local.set({ maxRecent: value });
  }
});

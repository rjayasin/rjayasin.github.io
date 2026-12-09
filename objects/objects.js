Common.paintFavicon({ glyph: '🪚', fontSize: 44, transparent: true });
Common.initDarkMode();
Common.initSitemapShortcut();

// Photos open in a lightbox; the links stay for cmd-click and no-JS. Arrows, the side buttons
// or a swipe step through the object's photos; a click anywhere else or Escape closes it.
const PHOTO_LINKS = 'a.shot, .photos a';
const lightbox = document.createElement('dialog');
lightbox.className = 'lightbox';
lightbox.innerHTML =
  '<figure><img alt="" /><figcaption></figcaption></figure>' +
  '<button type="button" class="lb-prev" aria-label="Previous photo">‹</button>' +
  '<button type="button" class="lb-next" aria-label="Next photo">›</button>';
document.body.append(lightbox);
const lbImg = lightbox.querySelector('img');
const lbCaption = lightbox.querySelector('figcaption');
const lbPrev = lightbox.querySelector('.lb-prev');
const lbNext = lightbox.querySelector('.lb-next');
let group = [];
let index = 0;

function showPhoto(i) {
  index = (i + group.length) % group.length;
  const link = group[index];
  lbImg.src = link.href;
  lbImg.alt = link.querySelector('img').alt;
  const caption = link.closest('figure')?.querySelector('figcaption');
  lbCaption.textContent = caption ? caption.textContent : '';
  lbCaption.hidden = !caption;
}

for (const link of document.querySelectorAll(PHOTO_LINKS)) {
  link.addEventListener('click', (e) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    group = [...link.closest('article').querySelectorAll(PHOTO_LINKS)];
    lbPrev.hidden = lbNext.hidden = group.length < 2;
    showPhoto(group.indexOf(link));
    lightbox.showModal();
  });
}

lbPrev.addEventListener('click', (e) => {
  e.stopPropagation();
  showPhoto(index - 1);
});
lbNext.addEventListener('click', (e) => {
  e.stopPropagation();
  showPhoto(index + 1);
});
lightbox.addEventListener('click', () => lightbox.close());
lightbox.addEventListener('keydown', (e) => {
  if (group.length < 2) return;
  if (e.key === 'ArrowLeft') showPhoto(index - 1);
  else if (e.key === 'ArrowRight') showPhoto(index + 1);
});

let swipeX = null;
lightbox.addEventListener('touchstart', (e) => (swipeX = e.touches[0].clientX), { passive: true });
lightbox.addEventListener('touchend', (e) => {
  if (swipeX === null || group.length < 2) return;
  const dx = e.changedTouches[0].clientX - swipeX;
  swipeX = null;
  if (Math.abs(dx) < 50) return;
  e.preventDefault();
  showPhoto(index + (dx < 0 ? 1 : -1));
});

import './style.css';
import './stills.css';
import { setupDemos } from './demo.js';
import { CATEGORIES, SERVICES } from './services.js';

if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
if (!location.hash && performance.getEntriesByType('navigation')[0]?.type === 'reload') scrollTo(0, 0);
const setSceneReady = setupDemos(document.querySelector('#flow'));
const opener = document.querySelector('#browse-services');
const dialog = document.querySelector('#service-directory');
const groups = dialog.querySelector('.directory-groups');
const featured = new Set(['chat', 'zero', 'iris', 'browser']);
for (const category of CATEGORIES) {
  const group = document.createElement('section');
  const heading = document.createElement('h3');
  heading.textContent = category.name;
  heading.style.color = category.hue;
  group.append(heading);
  for (const service of SERVICES.filter(item => item.cat === category.id && !featured.has(item.id))) {
    const link = document.createElement('a');
    link.href = service.url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = service.name;
    group.append(link);
  }
  groups.append(group);
}
opener.hidden = false;
opener.addEventListener('click', () => dialog.showModal());
dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });

// Let the HTML headline and links paint before loading the optional WebGL scene.
requestAnimationFrame(() => setTimeout(async () => {
  try {
    await import('./main.js');
    document.body.classList.remove('static-site');
    setSceneReady(true);
  } catch (error) {
    document.body.classList.add('scene-unavailable');
    console.warn('3D 장면을 열 수 없어 정지 화면으로 표시합니다.', error);
  }
}, 0));

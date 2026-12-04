const scenes = [
  { id: 'chat', label: 'Chat',
    start: '출시 리뷰 일정과 자료를 한 문장으로 요청합니다.',
    result: '리뷰 일정, 출시 계획서, 슬라이드 10장이 함께 준비됐습니다.' },
  { id: 'zero', label: 'Zero',
    start: '동네 비스트로의 메뉴와 영업시간을 적어 요청합니다.',
    result: 'Maison Elm의 사진과 메뉴를 담은 사이트가 공개됐습니다.' },
  { id: 'iris', label: 'Iris',
    start: 'Iris에서 만들고 싶은 작업을 고릅니다.',
    result: '시계 사진을 4배 확대한 뒤 5초 영상으로 연결했습니다.' },
  { id: 'browser', label: 'Browser',
    start: 'Obsidian 노트를 연결하는 외부 메모리 기능입니다.',
    result: '가격 결정 노트를 찾아 월 12달러라는 답과 근거를 보여줍니다.' },
];

export function setupDemos(section) {
  const panels = [...section.querySelectorAll('.step')];
  const nav = section.querySelector('.service-switch');
  const compact = matchMedia('(max-width: 760px), (max-aspect-ratio: 17/20), (hover: none) and (pointer: coarse), (prefers-reduced-motion: reduce)');
  let current = 0;
  let ready = false;
  let near = false;
  const views = scenes.map((scene, index) => {
    const panel = panels[index];
    const select = document.createElement('button');
    select.type = 'button';
    select.textContent = scene.label;
    select.setAttribute('aria-controls', 'demo-' + scene.id);
    nav.append(select);
    panel.id = 'demo-' + scene.id;
    const frame = document.createElement('figure');
    frame.className = 'still-frame';
    frame.innerHTML = '<div class="still-bar"><span class="still-source"></span><div class="still-switch" role="group" aria-label="시연 장면"><button type="button">시작</button><button type="button">결과</button></div></div><div class="still-image"><img decoding="async" /></div><figcaption aria-live="polite"></figcaption>';
    panel.querySelector('h2').after(frame);
    const image = frame.querySelector('img');
    const caption = frame.querySelector('figcaption');
    const source = frame.querySelector('.still-source');
    const switches = [...frame.querySelectorAll('button')];
    let moment = 'result';
    function paint() {
      const url = '/media/stills/' + scene.id + '-' + moment + '.webp';
      image.alt = scene[moment];
      if (near && current === index && section.classList.contains('stills') && image.getAttribute('src') !== url) image.src = url;
      source.textContent = moment === 'result' ? '공식 시연 캡처' : '모바일 화면 캡처';
      caption.textContent = scene[moment];
      switches.forEach((button, i) => button.setAttribute('aria-pressed', (i === 1) === (moment === 'result')));
    }
    switches.forEach((button, i) => button.addEventListener('click', () => { moment = i ? 'result' : 'start'; paint(); }));
    select.addEventListener('click', () => { current = index; sync(); });
    return { select, panel, paint };
  });
  function sync() {
    const stills = !ready || compact.matches;
    section.classList.toggle('stills', stills);
    nav.hidden = !stills;
    views.forEach(({select, panel, paint}, index) => {
      select.setAttribute('aria-pressed', current === index);
      if (stills) {
        panel.classList.toggle('on', current === index);
        panel.inert = current !== index;
      }
      paint();
    });
  }
  section.classList.add('managed');
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    near = true;
    sync();
    observer.disconnect();
  });
  observer.observe(section);
  compact.addEventListener('change', sync);
  sync();
  return (sceneReady) => { ready = sceneReady; sync(); };
}

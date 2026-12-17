(() => {
  const controls = document.querySelector('.paper-library-tools');
  if (!controls) return;
  const search = document.getElementById('paper-search');
  const topic = document.getElementById('paper-topic');
  const clear = document.getElementById('paper-filter-clear');
  const status = document.getElementById('paper-result-status');
  const empty = document.getElementById('paper-no-results');
  const categories = [...document.querySelectorAll('.paper-category')];
  const normalize = value => value.normalize('NFKC').toLocaleLowerCase();
  const entries = [...document.querySelectorAll('.paper-entry')].map(element => ({
    element,
    category: element.dataset.category,
    search: normalize(element.textContent),
    topics: [...element.querySelectorAll('.paper-tag')].map(button => button.dataset.topic)
  }));

  function update() {
    const words = normalize(search.value.trim()).split(/\s+/).filter(Boolean);
    const selected = topic.value;
    let count = 0;
    const categoryCounts = new Map();
    for (const entry of entries) {
      const matches = words.every(word => entry.search.includes(word)) && (!selected || entry.topics.includes(selected));
      entry.element.hidden = !matches;
      entry.element.querySelectorAll('.paper-tag').forEach(button => {
        button.setAttribute('aria-pressed', String(button.dataset.topic === selected));
      });
      if (matches) {
        count++;
        categoryCounts.set(entry.category, (categoryCounts.get(entry.category) || 0) + 1);
      } else {
        // Hidden papers reopen cleanly without retaining clipped nested panels.
        entry.element.querySelectorAll('.collapsible.active').forEach(button => {
          button.classList.remove('active');
          if (button.nextElementSibling) button.nextElementSibling.style.maxHeight = null;
        });
      }
    }
    let visibleCategories = 0;
    for (const category of categories) {
      const shown = categoryCounts.get(category.id) || 0;
      category.hidden = shown === 0;
      const jump = controls.querySelector(`[data-category-jump="${category.id}"]`);
      jump.hidden = shown === 0;
      jump.querySelector('span').textContent = String(shown);
      const total = Number(category.dataset.total);
      category.querySelector('.paper-category-count').textContent = shown === total ? `${total} research papers` : `${shown} of ${total} research papers`;
      if (shown) visibleCategories++;
    }
    empty.hidden = count !== 0;
    status.textContent = `${count} ${count === 1 ? 'paper' : 'papers'} in ${visibleCategories} ${visibleCategories === 1 ? 'category' : 'categories'}` + (selected ? ` · Topic: ${selected}` : '');
    clear.disabled = !search.value && !selected;
  }

  search.addEventListener('input', update);
  topic.addEventListener('change', update);
  clear.addEventListener('click', () => {
    search.value = '';
    topic.value = '';
    update();
    search.focus();
  });
  document.querySelector('main').addEventListener('click', event => {
    const button = event.target.closest('.paper-tag');
    if (!button) return;
    topic.value = topic.value === button.dataset.topic ? '' : button.dataset.topic;
    update();
    controls.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  });
  update();
})();

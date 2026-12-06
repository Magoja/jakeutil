// Costco Shopping List — dumb checklist renderer (v1)
// --------------------------------------------------------
// This page renders an ordered list carried in the ?list= URL parameter.
// It never decides the order itself: whoever created the link (an LLM
// following costco/llm.txt) already ordered the items by walk zone.
// This page renders them in payload order, grouped under zone headers.
//
// Check-off state is kept in localStorage on the shopper's device,
// keyed by the list payload, so a reload mid-shop keeps progress.
//
// Two payload formats are supported:
//   v1 (ordered array): {"v":1,"items":[{"n":"Milk","q":2,"z":"Dairy & Eggs"}, ...]}
//   legacy (category map): {"Dairy":{"Milk":2}, ...} — rendered in the old
//   config.json category order so links shared by the builder still work.
const shopping = {
  config: null,
  legacyData: null,
  flatItems: [], // {id, zone, name, count, status} — status: pending | completed
  rawParam: '',
  storageKey: '',

  async init() {
    this.parseUrl();
    if (this.legacyData) {
      this.config = await CostcoShared.loadConfig('unshift');
      this.buildLegacyList();
    }
    this.restoreState();
    this.renderList();
    this.attachPullToClear();
  },

  // Short hash of a string, for the localStorage key.
  hash(s) {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return h.toString(36);
  },

  parseUrl() {
    const params = new URLSearchParams(window.location.search);
    const listData = params.get('list') || '';
    this.rawParam = listData;
    this.storageKey = 'costco_checked_' + this.hash(listData);
    if (!listData) {
      this.flatItems = [];
      return;
    }
    let data = null;
    try {
      data = JSON.parse(decodeURIComponent(atob(listData)));
    } catch (e) {
      console.error('Invalid list data', e);
      this.flatItems = [];
      return;
    }
    if (data && Array.isArray(data.items)) {
      // v1: ordered array — render in this exact order, no re-sorting.
      this.flatItems = data.items.map((it) => ({
        id: (it.z || 'Find these') + '|' + it.n,
        zone: it.z || 'Find these',
        name: it.n,
        count: it.q && it.q > 1 ? it.q : 1,
        status: 'pending',
      }));
      return;
    }
    // Legacy category map — resolved against config.json in init().
    this.legacyData = data;
    this.flatItems = [];
  },

  buildLegacyList() {
    this.flatItems = [];
    (this.config.categories || []).forEach((cat) => {
      if (this.legacyData[cat.name]) {
        Object.entries(this.legacyData[cat.name]).forEach(([itemName, count]) => {
          this.flatItems.push({
            id: cat.name + '|' + itemName,
            zone: cat.name,
            name: itemName,
            count: count,
            status: 'pending',
          });
        });
      }
    });
  },

  restoreState() {
    let checked = [];
    try {
      checked = JSON.parse(localStorage.getItem(this.storageKey) || '[]');
    } catch (e) {
      checked = [];
    }
    const checkedSet = new Set(checked);
    this.flatItems.forEach((item) => {
      if (checkedSet.has(item.id)) item.status = 'completed';
    });
  },

  saveState() {
    try {
      const checked = this.flatItems
        .filter((item) => item.status === 'completed')
        .map((item) => item.id);
      localStorage.setItem(this.storageKey, JSON.stringify(checked));
    } catch (e) {
      console.error('Could not save check-off state', e);
    }
  },

  toggleItem(item, checked) {
    item.status = checked ? 'completed' : 'pending';
    this.saveState();
    this.renderList();
  },

  renderList() {
    const listEl = document.getElementById('shopping-list');
    listEl.innerHTML = '';

    let completedCount = 0;
    const totalCount = this.flatItems.length;

    if (totalCount === 0) {
      const li = document.createElement('li');
      li.className = 'list-item';
      li.style.justifyContent = 'center';
      li.style.color = 'var(--text-light)';
      li.textContent = 'No items in this list.';
      listEl.appendChild(li);
    }

    let lastZone = null;
    this.flatItems.forEach((item) => {
      if (item.status === 'completed') completedCount++;

      if (item.zone !== lastZone) {
        const header = document.createElement('li');
        header.className = 'zone-header';
        header.textContent = item.zone;
        listEl.appendChild(header);
        lastZone = item.zone;
      }

      const li = document.createElement('li');
      const label = document.createElement('label');
      label.className = 'check-row' + (item.status === 'completed' ? ' done' : '');

      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = item.status === 'completed';
      box.addEventListener('change', () => this.toggleItem(item, box.checked));

      const nameEl = document.createElement('span');
      nameEl.className = 'item-name';
      nameEl.textContent = item.name;

      label.appendChild(box);
      label.appendChild(nameEl);

      if (item.count > 1) {
        const countEl = document.createElement('span');
        countEl.className = 'item-count';
        countEl.textContent = '×' + item.count;
        label.appendChild(countEl);
      }

      li.appendChild(label);
      listEl.appendChild(li);
    });

    document.getElementById('completed-count').textContent = completedCount;
    document.getElementById('total-count').textContent = totalCount;
  },

  attachPullToClear() {
    let startY = 0;
    let isPulling = false;
    const pullDownEl = document.getElementById('pull-down');

    window.addEventListener('touchstart', (e) => {
      if (window.scrollY === 0) {
        startY = e.touches[0].clientY;
        isPulling = true;
      }
    });

    window.addEventListener('touchmove', (e) => {
      if (!isPulling) return;
      const currentY = e.touches[0].clientY;
      const distance = currentY - startY;

      if (distance > 50) {
        pullDownEl.style.display = 'block';
        if (distance > 120) {
          pullDownEl.textContent = 'Release to clear completed!';
          pullDownEl.style.color = 'var(--primary)';
        } else {
          pullDownEl.textContent = 'Pull down to clear completed...';
          pullDownEl.style.color = 'var(--text-light)';
        }
      }
    });

    window.addEventListener('touchend', (e) => {
      if (!isPulling) return;
      isPulling = false;
      const currentY = e.changedTouches[0].clientY;

      if (currentY - startY > 120) {
        this.clearCompleted();
      }

      pullDownEl.style.display = 'none';
      pullDownEl.style.color = 'var(--text-light)';
    });
  },

  clearCompleted() {
    this.flatItems = this.flatItems.filter((item) => item.status === 'pending');
    this.saveState();
    this.renderList();
  },

  cloneAndEdit() {
    // Reconstruct list into the format the builder expects
    // ({Zone: {Item: count}}). Zone plays the builder's category role.
    const selections = {};
    this.flatItems.forEach((item) => {
      if (!selections[item.zone]) selections[item.zone] = {};
      selections[item.zone][item.name] = item.count;
    });

    // Save to local storage so builder opens it
    localStorage.setItem('costco_builder_state', JSON.stringify(selections));

    // Redirect to builder
    const url = window.location.origin + window.location.pathname.replace('shopping.html', 'index.html');
    window.location.href = url;
  },
};

window.onload = () => shopping.init();

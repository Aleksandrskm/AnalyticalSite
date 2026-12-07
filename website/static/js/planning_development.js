'use strict';

import { Loader } from './Loader.js';

// ==================== Конфигурация ====================

const API_BASE_URL = 'http://185.192.247.60:8910';
const DEFAULT_SETTLEMENT_ID = 13917429;

const LS_KEYS = {
    regions: 'pd_regions',
    idNp: 'pd_id_np'
};

const CATEGORY_ORDER = [
    'Мобильная связь', 'ШПД', 'Телевидение', 'Радиовещание',
    'Спутниковая связь', 'Проводная связь', 'Почтовая связь'
];

/**
 * key — суффикс полей в ответе /communication_rating/settlements/{id}.
 * keyFallback — альтернативный суффикс (например, "post" для "posts").
 * key === null — спутниковая связь: все значения = 0 (по требованию).
 */
const TECHNOLOGY_CARDS = [
    { category: 'Мобильная связь',   title: 'ВС 5G',              key: '5g' },
    { category: 'Мобильная связь',   title: 'ВС 4G (LTE)',        key: 'lte' },
    { category: 'Мобильная связь',   title: 'ВС 2G (GSM)',        key: 'gsm' },
    { category: 'Мобильная связь',   title: 'ВС ТЕТРА',           key: 'tetra' },
    { category: 'ШПД',               title: 'Точки доступа WiFi', key: 'wifi' },
    { category: 'Телевидение',       title: 'Вышки ТВ',           key: 'tv' },
    { category: 'Радиовещание',      title: 'Вышки РВ',           key: 'rv' },
    { category: 'Спутниковая связь', title: 'Терминалы',          key: null },
    { category: 'Спутниковая связь', title: 'Телефоны',           key: null },
    { category: 'Спутниковая связь', title: 'ЗССС',               key: null },
    { category: 'Проводная связь',   title: 'Узлы связи',         key: 'comm_hubs' },
    { category: 'Проводная связь',   title: 'Таксофоны',          key: 'payphones' },
    { category: 'Проводная связь',   title: 'ВОЛС',               key: 'focl' },
    { category: 'Почтовая связь',    title: 'Почтовые отделения', key: 'posts', keyFallback: 'post' }
];

/**
 * Алиасы ключей — на случай, если API использует другие обозначения
 * для узлов связи и почтовых отделений.
 */
const KEY_ALIASES = {
    comm_hubs: ['comm_hubs', 'commhubs', 'communication_hubs', 'communicationhubs', 'hubs'],
    posts:     ['posts', 'post', 'post_offices', 'post_office', 'postal_offices', 'postal']
};

/**
 * Алиасы метрики «количество» — API может называть счётчик по-разному.
 * Порядок важен: сначала пробуем основной вариант count_res, затем остальные.
 */
const COUNT_METRIC_ALIASES = [
    'count_res', 'count', 'objects', 'total', 'number', 'quantity', 'qty'
];

const SVG_NS = 'http://www.w3.org/2000/svg';

// Пороговые значения → цвет зоны (совпадают с CSS-переменными --pd-scale-*)
const SCALE_STEPS = [
    [20,       '#f57c00'], // var(--pd-scale-orange)
    [40,       '#5ff1ff'], // var(--pd-scale-cyan)
    [60,       '#618CEA'], // var(--pd-scale-blue)
    [80,       '#69f034'], // var(--pd-scale-green-light)
    [Infinity, '#0f8a0b']  // var(--pd-scale-green-dark)
];

// Предрасчёт геометрии SVG-стрелки (константна — меняются только заливка и текст)
const ARROW_GEOMETRY = (() => {
    const H = 44, h = 22, headW = 18, bodyW = 36;
    const W = headW + bodyW;
    const halfH = H / 2, halfBodyH = h / 2;
    return {
        W, H,
        points: [
            [0, halfH],
            [headW, 0],
            [headW, halfH - halfBodyH],
            [W, halfH - halfBodyH],
            [W, halfH + halfBodyH],
            [headW, halfH + halfBodyH],
            [headW, H]
        ].map(([x, y]) => `${x},${y}`).join(' '),
        textX: (headW + W) / 2,
        textY: halfH
    };
})();

// ==================== localStorage ====================

function lsGet(key, def = '') {
    try {
        const v = localStorage.getItem(key);
        return v === null ? def : v;
    } catch {
        return def;
    }
}

function lsSet(key, value) {
    try { localStorage.setItem(key, value); } catch { /* приватный режим */ }
}

// ==================== Параметры URL ====================

const urlParams    = new URLSearchParams(window.location.search);
const regionsParam = urlParams.get('regions');
const idNpParam    = urlParams.get('id_np');

if (regionsParam) lsSet(LS_KEYS.regions, regionsParam);
if (idNpParam)    lsSet(LS_KEYS.idNp, idNpParam);

const TARGET_SETTLEMENT_ID =
    idNpParam ||
    lsGet(LS_KEYS.idNp, '') ||
    String(DEFAULT_SETTLEMENT_ID);

console.log(
    '[pd] effective id_np =', TARGET_SETTLEMENT_ID,
    '(from',
        idNpParam ? 'URL' :
        lsGet(LS_KEYS.idNp, '') ? 'localStorage' :
        'DEFAULT',
    ')'
);

// ==================== API ====================

async function fetchSettlementById(settlementId) {
    const url = `${API_BASE_URL}/territories/settlements/${encodeURIComponent(settlementId)}`;
    const response = await fetch(url, { method: 'GET', headers: { 'Accept': 'application/json' } });
    if (!response.ok) throw new Error(`HTTP ${response.status} при запросе ${url}`);
    return response.json();
}

/**
 * Пробует несколько возможных путей (с подчёркиванием / дефисом, разный порядок).
 * Возвращает первый успешный ответ.
 */
async function fetchCommunicationRating(settlementId) {
    const id = encodeURIComponent(settlementId);
    const candidates = [
        `/communication_rating/settlements/${id}`,
        `/communication-rating/settlements/${id}`,
        `/settlements/${id}/communication-rating`,
        `/settlements/${id}/communication_rating`
    ];

    const errors = [];
    for (const path of candidates) {
        const url = `${API_BASE_URL}${path}`;
        try {
            const response = await fetch(url, {
                method: 'GET',
                headers: { 'Accept': 'application/json' }
            });
            if (!response.ok) {
                errors.push(`${url} → HTTP ${response.status}`);
                continue;
            }
            return await response.json();
        } catch (e) {
            errors.push(`${url} → ${e.message}`);
        }
    }

    throw new Error(
        'Не удалось получить рейтинг связи.\n' + errors.join('\n') +
        '\n\nВозможные причины:\n' +
        ' • CORS — сервер не разрешает ваш origin;\n' +
        ' • mixed content — страница по https, а API по http;\n' +
        ' • неверный путь — сверьтесь с ' + API_BASE_URL + '/openapi.json'
    );
}

// ==================== Нормализация населённого пункта ====================

function pickFirst(source, paths) {
    if (!source) return undefined;
    for (const path of paths) {
        let cur = source;
        for (const part of path.split('.')) {
            if (cur == null || typeof cur !== 'object' || !(part in cur)) {
                cur = undefined;
                break;
            }
            cur = cur[part];
        }
        if (cur !== undefined && cur !== null && cur !== '') return cur;
    }
    return undefined;
}

function findSettlementNode(raw) {
    if (!raw || typeof raw !== 'object') return null;
    if (Array.isArray(raw)) {
        for (const item of raw) {
            const found = findSettlementNode(item);
            if (found) return found;
        }
        return null;
    }

    const idValue = raw.id ?? raw.settlement_id;
    const hasName = raw.name || raw.settlement_name || raw.title;
    if (idValue != null && String(idValue) === String(TARGET_SETTLEMENT_ID) && hasName) return raw;
    if (hasName && (
        raw.population != null || raw.region_name != null ||
        raw.region != null || raw.fias_id != null
    )) return raw;

    for (const key of ['settlement', 'data', 'result', 'item', 'object', 'info', 'settlements']) {
        if (raw[key]) {
            const found = findSettlementNode(raw[key]);
            if (found) return found;
        }
    }
    for (const value of Object.values(raw)) {
        if (value && typeof value === 'object') {
            const found = findSettlementNode(value);
            if (found) return found;
        }
    }
    return null;
}

function normalizeSettlement(raw) {
    const node = findSettlementNode(raw) ||
        (Array.isArray(raw) && raw.length ? raw[0] : (raw || {}));

    return {
        id: pickFirst(node, ['id', 'settlement_id']) ?? TARGET_SETTLEMENT_ID,
        name: pickFirst(node, ['name', 'settlement_name', 'title']),
        region_name: pickFirst(node, ['region_name', 'region.name', 'region']),
        district_name: pickFirst(node, ['district_name', 'district.name', 'district', 'municipality_name']),
        population: pickFirst(node, ['population', 'population_count', 'people', 'residents']),
        area: pickFirst(node, ['area', 'area_km2', 'square', 'area_sq_km']),
        lat: pickFirst(node, ['lat', 'latitude']),
        lon: pickFirst(node, ['lon', 'lng', 'longitude']),
        fias_id: pickFirst(node, ['fias_id', 'fias', 'fias_code', 'fias_guid'])
    };
}

// ==================== DOM-хелперы ====================

function setText(id, value) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = (value === undefined || value === null || value === '') ? '—' : value;
}

function fmt4(v) {
    if (v === undefined || v === null || v === '') return '—';
    const n = Number(v);
    return Number.isFinite(n) ? n.toFixed(4) : v;
}

function renderSettlementHeader(s) {
    setText('pd-header-name', s.name || `ID: ${s.id}`);
    setText('pd-header-region', s.region_name);
    setText('pd-header-district', s.district_name);
}

function renderSettlementInfo(s) {
    setText('pd-info-population',
        s.population != null ? Number(s.population).toLocaleString('ru-RU') : '—');
    setText('pd-info-area', fmt4(s.area));
    setText('pd-info-lat',  fmt4(s.lat));
    setText('pd-info-lon',  fmt4(s.lon));
    setText('pd-info-fias', s.fias_id);
}

// ==================== Утилиты ====================

function clampPercent(value) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
}

function getScaleColor(percent) {
    const p = clampPercent(percent);
    for (const [limit, color] of SCALE_STEPS) {
        if (p <= limit) return color;
    }
    return SCALE_STEPS[SCALE_STEPS.length - 1][1];
}

function getArrowTop(percent) {
    return `${100 - clampPercent(percent)}%`;
}

function toDisplayValue(value) {
    return (value === undefined || value === null || value === '') ? '—' : value;
}

function toNumberOrNull(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}

// ==================== Индексирование ответа API ====================

/**
 * Однократно обходит вложенный объект ответа и строит плоский индекс
 * «поле → значение». Глубина увеличена до 5, добавлен обход массивов.
 *
 * Приоритет отдаётся «верхним» полям: если ключ уже встречался,
 * он не перезаписывается значением с большей глубины.
 */
function buildFieldIndex(source, out = {}, depth = 0, maxDepth = 5) {
    if (!source || typeof source !== 'object' || depth > maxDepth) return out;

    for (const [key, value] of Object.entries(source)) {
        if (value === undefined || value === null) continue;
        if (!(key in out)) out[key] = value;

        if (typeof value === 'object') {
            if (Array.isArray(value)) {
                for (const item of value) {
                    if (item && typeof item === 'object') {
                        buildFieldIndex(item, out, depth + 1, maxDepth);
                    }
                }
            } else {
                buildFieldIndex(value, out, depth + 1, maxDepth);
            }
        }
    }
    return out;
}

function isPrimitive(v) {
    return v !== undefined && (v === null || typeof v !== 'object');
}

/**
 * Ищет метрику для карточки несколькими способами (в порядке приоритета):
 *  1) плоский ключ  metric_key  — count_res_comm_hubs
 *  2) обратный      key_metric  — comm_hubs_count_res
 *  3) вложенный     index[key][metric] — { comm_hubs: { count_res: 5 } }
 *  4) вложенный     index[metric][key] — { count_res: { comm_hubs: 5 } }
 *
 * Возвращает только скалярные значения, чтобы не подставить объект
 * вместо числа (например, если index['rating'] — это объект).
 */
function pickMetric(index, metric, keys) {
    for (const k of keys) {
        // 1) metric_key
        const flat = index[`${metric}_${k}`];
        if (isPrimitive(flat)) return flat;

        // 2) key_metric
        const reverse = index[`${k}_${metric}`];
        if (isPrimitive(reverse)) return reverse;

        // 3) index[key][metric]
        const nodeByKey = index[k];
        if (nodeByKey && typeof nodeByKey === 'object' && !Array.isArray(nodeByKey)) {
            const v = nodeByKey[metric];
            if (isPrimitive(v)) return v;
        }

        // 4) index[metric][key]
        const nodeByMetric = index[metric];
        if (nodeByMetric && typeof nodeByMetric === 'object' && !Array.isArray(nodeByMetric)) {
            const v = nodeByMetric[k];
            if (isPrimitive(v)) return v;
        }
    }
    return undefined;
}

/**
 * Количество ищется с учётом алиасов метрики (count_res / count / objects / …).
 * Это спасает, если API называет счётчик иначе для отдельных видов связи.
 */
function pickQuantity(index, keys) {
    for (const metric of COUNT_METRIC_ALIASES) {
        const v = pickMetric(index, metric, keys);
        if (v !== undefined) return v;
    }
    return undefined;
}

function getKeysFor(cardDef) {
    const base = [cardDef.key, cardDef.keyFallback].filter(Boolean);
    const aliases = cardDef.key && KEY_ALIASES[cardDef.key] ? KEY_ALIASES[cardDef.key] : [];
    return [...new Set([...base, ...aliases])];
}

// ==================== Карточки: данные ====================

function buildCardData(index, cardDef) {
    // Спутниковая связь — все значения = 0 (по требованию)
    if (!cardDef.key) {
        return {
            category: cardDef.category,
            title: cardDef.title,
            percent: 0,
            qty: 0, area: 0, capacity: 0, traffic: 0, operators: 0
        };
    }

    const keys = getKeysFor(cardDef);
    const pick = metric => pickMetric(index, metric, keys);

    return {
        category: cardDef.category,
        title: cardDef.title,
        percent:   clampPercent(toNumberOrNull(pick('rating')) ?? 0),
        qty:       toDisplayValue(pickQuantity(index, keys)),
        area:      toDisplayValue(pick('communication_coverage_percent')),
        capacity:  toDisplayValue(pick('population_percent')),
        traffic:   toDisplayValue(pick('traffic_percent')),
        operators: toDisplayValue(pick('operators_percent'))
    };
}

function buildAllCardData(rawRating) {
    const index = rawRating ? buildFieldIndex(rawRating) : {};
    const cards = TECHNOLOGY_CARDS.map(def => buildCardData(index, def));

    // Одно aggregate-предупреждение вместо отдельного на каждую пустую карточку
    if (Object.keys(index).length > 0) {
        const emptyTitles = cards
            .filter(c =>
                c.qty === '—' && c.area === '—' && c.capacity === '—' &&
                c.traffic === '—' && c.operators === '—'
            )
            .map(c => c.title);

        if (emptyTitles.length) {
            console.warn(
                `[pd] Нет данных для карточек: ${emptyTitles.join(', ')}. ` +
                `Доступные ключи: ${Object.keys(index).slice(0, 40).join(', ')}…`
            );

            // Диагностика для проблемных категорий: какие ключи вообще есть
            for (const [cardKey, aliases] of Object.entries(KEY_ALIASES)) {
                const related = Object.keys(index).filter(k => {
                    if (aliases.some(a => k.toLowerCase().includes(a.toLowerCase()))) return true;
                    if (cardKey === 'comm_hubs' && /hub/i.test(k)) return true;
                    return false;
                });
                if (related.length) {
                    console.log(`[pd] Ключи, связанные с "${cardKey}":`, related);
                    for (const key of related) {
                        console.log(`  index['${key}'] =`, index[key]);
                    }
                }
            }
        }
    }

    return cards;
}

function groupCardsByCategory(cards) {
    const groups = new Map(CATEGORY_ORDER.map(c => [c, []]));
    for (const item of cards) {
        const list = groups.get(item.category);
        if (list) list.push(item);
    }
    return groups;
}

function averagePercent(cards) {
    if (!cards.length) return 0;
    let sum = 0;
    for (const item of cards) sum += clampPercent(item.percent);
    return Math.round(sum / cards.length);
}

// ==================== SVG-помощники ====================

function svgEl(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
}

/**
 * Блочная стрелка, указывающая влево на вертикальную диаграмму.
 * Геометрия предрасчитана в ARROW_GEOMETRY; заливка = цвет зоны,
 * на которую указывает остриё; значение выводится внутри тела.
 */
function createArrowSvg(percent) {
    const p = clampPercent(percent);
    const { W, H, points, textX, textY } = ARROW_GEOMETRY;

    const svg = svgEl('svg', {
        class: 'pd-mini-arrow',
        width: W,
        height: H,
        viewBox: `0 0 ${W} ${H}`,
        role: 'img',
        'aria-label': `${p}%`
    });

    svg.appendChild(svgEl('polygon', {
        points,
        fill: getScaleColor(p),
        stroke: '#2c3e50',
        'stroke-width': 1,
        'stroke-linejoin': 'round'
    }));

    const text = svgEl('text', {
        x: textX,
        y: textY,
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
        'font-family': 'Arial, Helvetica, sans-serif',
        'font-size': 16,
        'font-weight': 'bold',
        fill: '#000000'
    });
    text.textContent = `${p}%`;
    svg.appendChild(text);

    return svg;
}

function createChart(percent) {
    const p = clampPercent(percent);

    const wrapper = document.createElement('div');
    wrapper.className = 'pd-chart-wrapper';

    const chart = document.createElement('div');
    chart.className = 'pd-mini-chart';

    // Цвета зон заданы в CSS (.pd-mini-chart__zone:nth-child(n))
    for (let i = 0; i < SCALE_STEPS.length; i++) {
        const zone = document.createElement('div');
        zone.className = 'pd-mini-chart__zone';
        chart.appendChild(zone);
    }

    const arrowGroup = document.createElement('div');
    arrowGroup.className = 'pd-arrow-group';
    arrowGroup.style.setProperty('--pd-arrow-top', getArrowTop(p));
    arrowGroup.appendChild(createArrowSvg(p));

    chart.appendChild(arrowGroup);
    wrapper.appendChild(chart);
    return wrapper;
}

// ==================== Таблица карточки ====================

function createTable(data) {
    const rows = [
        ['Количество',        data.qty],
        ['Терр. дост., %',    data.area],
        ['Аб. емкость, %',    data.capacity],
        ['Проп. сп., %',      data.traffic],
        ['Конкурентность, %', data.operators]
    ];

    const table = document.createElement('table');
    table.className = 'pd-card-table';

    const fragment = document.createDocumentFragment();
    for (const [label, value] of rows) {
        // Наименование
        const trLabel = document.createElement('tr');
        trLabel.className = 'pd-card-table__label-row';
        const tdLabel = document.createElement('td');
        tdLabel.className = 'td-label';
        tdLabel.textContent = label;
        trLabel.appendChild(tdLabel);

        // Значение
        const trValue = document.createElement('tr');
        trValue.className = 'pd-card-table__value-row';
        const tdValue = document.createElement('td');
        tdValue.className = 'td-value';
        tdValue.textContent = toDisplayValue(value);
        trValue.appendChild(tdValue);

        fragment.append(trLabel, trValue);
    }
    table.appendChild(fragment);
    return table;
}

function createCard(data) {
    const card = document.createElement('div');
    card.className = 'pd-card';

    const title = document.createElement('div');
    title.className = 'pd-card__title';
    title.textContent = data.title;
    card.appendChild(title);

    const body = document.createElement('div');
    body.className = 'pd-card-body';
    body.appendChild(createChart(data.percent));
    body.appendChild(createTable(data));

    card.appendChild(body);
    return card;
}

// ==================== Шкала категории ====================

function createTypeGaugeHeader(category, percent) {
    const p = clampPercent(percent);
    const deficit = 100 - p;

    const header = document.createElement('div');
    header.className = 'pd-column-header';

    const title = document.createElement('b');
    title.textContent = category;
    header.appendChild(title);

    const track = document.createElement('div');
    track.className = 'pd-gauge-track';

    const marker = document.createElement('i');
    marker.className = 'pd-gauge-marker';
    marker.style.left = `${p}%`;
    track.appendChild(marker);
    header.appendChild(track);

    const legend = document.createElement('div');
    legend.className = 'pd-type-legend';
    legend.innerHTML =
        `<span class="pd-positive">Обеспеченность <b>${p}%</b></span>` +
        `<span class="pd-negative">Дефицит <b>${deficit}%</b></span>`;
    header.appendChild(legend);

    return header;
}

// ==================== Общая шкала ====================

function updateOverallGauge(percent) {
    const p = clampPercent(percent);

    const marker = document.querySelector('.pd-overall .pd-gauge-marker-top');
    if (marker) marker.style.left = `${p}%`;

    const posB = document.querySelector('.pd-overall-legend .pd-positive b');
    const negB = document.querySelector('.pd-overall-legend .pd-negative b');
    if (posB) posB.textContent = `${p}%`;
    if (negB) negB.textContent = `${100 - p}%`;
}

// ==================== Рендер объединённой таблицы ====================

function renderUnifiedGrid(rawRating) {
    const container = document.getElementById('pd-dashboard-grid');
    if (!container) return;

    const allCards = buildAllCardData(rawRating);
    const groups = groupCardsByCategory(allCards);

    const headersRow = document.createElement('div');
    headersRow.className = 'pd-headers-row';

    const cardsRow = document.createElement('div');
    cardsRow.className = 'pd-cards-row';
    cardsRow.hidden = true;

    const categoryAverages = [];

    for (const category of CATEGORY_ORDER) {
        const cards = groups.get(category);
        if (!cards || !cards.length) continue;

        const avg = averagePercent(cards);
        categoryAverages.push(avg);

        headersRow.appendChild(createTypeGaugeHeader(category, avg));

        const column = document.createElement('div');
        column.className = 'pd-category-column__cards';
        for (const item of cards) column.appendChild(createCard(item));
        cardsRow.appendChild(column);
    }

    // Плашка-переключатель
    const expandBar = document.createElement('div');
    expandBar.className = 'pd-expand-bar';

    const toggleButton = document.createElement('button');
    toggleButton.type = 'button';
    toggleButton.className = 'pd-expand-bar__button';
    toggleButton.setAttribute('aria-expanded', 'false');
    toggleButton.setAttribute('aria-label', 'Показать подробную информацию');

    // Стрелка — тот же символ ▷, что и в pd-link-title (без заливки)
    const arrow = document.createElement('span');
    arrow.className = 'pd-expand-bar__arrow';
    arrow.textContent = '▶';
    toggleButton.appendChild(arrow);

    toggleButton.addEventListener('click', () => {
        const next = toggleButton.getAttribute('aria-expanded') !== 'true';

        toggleButton.setAttribute('aria-expanded', String(next));
        toggleButton.setAttribute(
            'aria-label',
            next ? 'Скрыть подробную информацию' : 'Показать подробную информацию'
        );

        // Поворот стрелки управляется CSS через .is-open
        toggleButton.classList.toggle('is-open', next);
        cardsRow.hidden = !next;
    });

    expandBar.appendChild(toggleButton);

    // Порядок: заголовки → плашка → карточки
    container.replaceChildren(headersRow, expandBar, cardsRow);

    // Общая обеспеченность — среднее по категориям
    const overall = categoryAverages.length
        ? Math.round(categoryAverages.reduce((a, b) => a + b, 0) / categoryAverages.length)
        : 0;
    updateOverallGauge(overall);
}

// ==================== Видимый баннер ошибки ====================

function showErrorBanner(message) {
    const host = document.querySelector('.pd-layout');
    if (!host) { alert(message); return; }

    host.querySelector('.pd-error-banner')?.remove();

    const box = document.createElement('div');
    box.className = 'pd-error-banner';
    box.style.cssText =
        'border:2px solid #cc0000;background:#fff0f0;color:#7a0000;' +
        'padding:12px 16px;font-size:13px;white-space:pre-wrap;' +
        'font-family:monospace;line-height:1.4;';
    box.textContent = 'Не удалось загрузить данные рейтинга связи.\n\n' + message;
    host.prepend(box);
}

// ==================== Кнопки-аккордеоны ====================

function initExpandButtons() {
    document.addEventListener('click', event => {
        const button = event.target.closest('.pd-expand-button');
        if (!button) return;

        const panel = document.getElementById(button.getAttribute('aria-controls'));
        if (!panel) return;

        const next = button.getAttribute('aria-expanded') !== 'true';

        button.setAttribute('aria-expanded', String(next));
        panel.hidden = !next;
        button.classList.toggle('is-open', next);
    });
}

// ==================== Инициализация ====================

async function initPage() {
    const loader = new Loader('.loader-container');
    loader.show('Загрузка данных...');

    try {
        if (!TARGET_SETTLEMENT_ID) {
            console.error('[pd] Не задан ID населённого пункта (id_np).');
            setText('pd-header-name', 'Населённый пункт не выбран');
            setText('pd-header-region', '—');
            setText('pd-header-district', '—');
            setText('pd-info-population', '—');
            setText('pd-info-area', '—');
            setText('pd-info-lat', '—');
            setText('pd-info-lon', '—');
            setText('pd-info-fias', '—');
            renderUnifiedGrid(null);
            showErrorBanner(
                'Не указан ID населённого пункта.\n\n' +
                'Передайте его в URL, например:\n' +
                '  /planning_development?regions=29&id_np=11428329\n\n' +
                'или выберите НП в списке на предыдущей странице.'
            );
            return;
        }

        const [settlementRes, ratingRes] = await Promise.allSettled([
            fetchSettlementById(TARGET_SETTLEMENT_ID),
            fetchCommunicationRating(TARGET_SETTLEMENT_ID)
        ]);

        // --- населённый пункт ---
        if (settlementRes.status === 'fulfilled') {
            const settlement = normalizeSettlement(settlementRes.value);
            renderSettlementHeader(settlement);
            renderSettlementInfo(settlement);
        } else {
            console.error('[pd] Ошибка загрузки населённого пункта:', settlementRes.reason);
            setText('pd-header-name', `Населённый пункт id ${TARGET_SETTLEMENT_ID}`);
            setText('pd-header-region', '—');
            setText('pd-header-district', '—');
            setText('pd-info-population', '—');
            setText('pd-info-area', '—');
            setText('pd-info-lat', '—');
            setText('pd-info-lon', '—');
            setText('pd-info-fias', '—');
        }

        // --- рейтинг связи ---
        if (ratingRes.status === 'fulfilled') {
            renderUnifiedGrid(ratingRes.value);
        } else {
            console.error('[pd] Ошибка загрузки рейтинга связи:', ratingRes.reason);
            renderUnifiedGrid(null);
            showErrorBanner(String(ratingRes.reason?.message || ratingRes.reason));
        }
    } finally {
        loader.close();
    }
    initExpandButtons();
}

document.addEventListener('DOMContentLoaded', initPage);
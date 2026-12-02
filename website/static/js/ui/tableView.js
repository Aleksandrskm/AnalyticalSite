'use strict';
import { state } from '../core/state.js';
import { LS_KEYS, lsGet } from '../core/storage.js';
import {
    SETTLEMENTS_DB_TO_OBJECT_KEY, RANKING_DB_TO_OBJECT_KEY,
    SETTLEMENTS_COLUMN_LABELS, RANKING_COLUMN_LABELS
} from '../core/constants.js';
import { buildRatingGroups } from '../core/ratingGroups.js';
import { getValueByDbColumn } from '../services/settlementsService.js';
import { editRow } from '../db.js';
import { TABLE_SETTLEMENTS, TABLE_RANKING, EDIT_DB_NAME } from '../core/constants.js';
import { hideChartContainer, destroyChart } from './chartView.js';
import { destroyAnalyticsDashboard } from './analyticsView.js';
import { showPlaceholder, hidePlaceholder, showResPageSize, renderPopup } from './common.js';
import { showSettlementButtons, hideSettlementButtons } from '../buttons/resButtons.js';
import {
    showCalculateAllButton,
    hideCalculateAllButton,
    showCalculateSelectedButton,
    hideCalculateSelectedButton
} from '../buttons/calculateButtons.js';
import {
    resetAndHideSelectedSettlement,
    setSelectedSettlement,
    showSelectedSettlementBlock
} from './selectedSettlement.js';
import { openEditModal } from './modals/editModal.js';

/* ================= ФИЛЬТРЫ ================= */
export function filterData(data, field, value, exactMatch = false) {
    if (!value || !field) return data;
    return data.filter(row => {
        const v = row[field];
        if (v === null || v === undefined) return false;
        const s = String(v), q = String(value);
        return exactMatch
            ? s.toLowerCase() === q.toLowerCase()
            : s.toLowerCase().includes(q.toLowerCase());
    });
}

const RATING_FIELDS = new Set([
    'rating',
    ...Object.values(RANKING_DB_TO_OBJECT_KEY).filter(k => k !== 'id')
]);

export function filterDataWithRatings(data, ratings, field, value, exactMatch = false) {
    if (!value || !field) return data;
    return data.filter(row => {
        const v = RATING_FIELDS.has(field) ? (ratings[String(row.id)] || {})[field] : row[field];
        if (v === null || v === undefined) return false;
        const s = String(v), q = String(value);
        return exactMatch
            ? s.toLowerCase() === q.toLowerCase()
            : s.toLowerCase().includes(q.toLowerCase());
    });
}

/* ================= СОРТИРОВКА ================= */
export function sortDataWithRatings(data, ratings, sortField, sortOrder) {
    if (!sortField || !data.length) return data;
    const isRating = RATING_FIELDS.has(sortField);
    const cached = data.map(item => {
        let value = isRating ? (ratings[String(item.id)] || {})[sortField] : item[sortField];
        if (value === undefined || value === null) value = '';
        else if (typeof value === 'string') value = value.toLowerCase();
        return { item, sortValue: value };
    });
    cached.sort((a, b) => {
        const va = a.sortValue, vb = b.sortValue;
        if (typeof va === 'number' && typeof vb === 'number')
            return sortOrder === 'asc' ? va - vb : vb - va;
        if (typeof va === 'string' && typeof vb === 'string')
            return sortOrder === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
        return sortOrder === 'asc'
            ? String(va).localeCompare(String(vb))
            : String(vb).localeCompare(String(va));
    });
    return cached.map(c => c.item);
}

export function getPageData(allData, page, pageSize) {
    const start = page * pageSize;
    return allData.slice(start, Math.min(start + pageSize, allData.length));
}

/* ================= ЛОКАЛЬНОЕ ОБНОВЛЕНИЕ ================= */
export function applyLocalUpdates(settlementId, table, updates) {
    if (!updates || !Object.keys(updates).length) return;
    if (table === 'settlements') {
        const item = state.settlementsData.items.find(it => String(it.id) === String(settlementId));
        if (!item) return;
        Object.keys(updates).forEach(dbCol => {
            const objKey = SETTLEMENTS_DB_TO_OBJECT_KEY[dbCol] || dbCol;
            let v = updates[dbCol];
            if (v === null) { item[objKey] = null; return; }
            if (v !== '' && !isNaN(v)) {
                const textFields = ['NAME', 'OTHER_NAME', 'REGION_NAME', 'DISTRICT', 'FIAS_GUID', 'REGION_CODE'];
                if (!textFields.includes(dbCol)) {
                    const n = Number(v);
                    v = Number.isInteger(n) ? n : Math.round(n);
                }
            }
            item[objKey] = v;
        });
    } else if (table === 'ranking') {
        const rating = state.allRatings[String(settlementId)];
        if (!rating) return;
        Object.keys(updates).forEach(dbCol => {
            const objKey = RANKING_DB_TO_OBJECT_KEY[dbCol] || dbCol;
            let v = updates[dbCol];
            if (v === null) { rating[objKey] = null; return; }
            if (v !== '' && !isNaN(v)) {
                const n = Number(v);
                v = Number.isInteger(n) ? n : Math.round(n);
            }
            rating[objKey] = v;
        });
    }
}

/* ================= ЗАГОЛОВОК ТАБЛИЦЫ ================= */
function buildTableTitle(baseTitle, data) {
    const rows = Array.isArray(data) ? data : [];

    const selectedCodes = new Set(
        (Array.isArray(state.currentRegions) ? state.currentRegions : [])
            .map(r => (typeof r === 'string' ? r : (r && r.code) || ''))
            .filter(Boolean)
            .map(String)
    );
    const isAllRegions = selectedCodes.size === 0;

    const regionNamesSet = new Set();
    rows.forEach(r => {
        if (!r) return;
        const name = (r.region_name || '').trim();
        if (!name) return;
        if (!isAllRegions) {
            const code = r.region_code != null ? String(r.region_code) : '';
            if (!selectedCodes.has(code)) return;
        }
        regionNamesSet.add(name);
    });
    const regionNames = Array.from(regionNamesSet);

    const allRadio = document.getElementById('number-settlements');
    const isAllPop = allRadio ? allRadio.checked : false;

    let minPop = null, maxPop = null;
    if (!isAllPop) {
        const pr = state.currentPopRange;
        if (Array.isArray(pr)) {
            minPop = pr[0] ?? null;
            maxPop = pr[1] ?? null;
        } else if (pr && typeof pr === 'object') {
            minPop = (pr.min ?? pr.from ?? null);
            maxPop = (pr.max ?? pr.to   ?? null);
        }
        if (minPop === null) {
            const el = document.getElementById('numbers-settlement');
            if (el && el.value !== '') minPop = el.value;
        }
        if (maxPop === null) {
            const el = document.getElementById('numbers-settlements');
            if (el && el.value !== '') maxPop = el.value;
        }
    }

    const norm = v => (v === undefined || v === null || v === '') ? null : v;
    minPop = norm(minPop);
    maxPop = norm(maxPop);
    const hasPop = (minPop !== null) || (maxPop !== null);

    const popPart = hasPop
        ? `для НП численностью от ${minPop !== null ? minPop : '0'} до ${maxPop !== null ? maxPop : '∞'} чел.`
        : '';

    let suffix = '';
    if (isAllRegions) {
        if (regionNames.length === 1) {
            suffix = `: ${regionNames[0]} для всех НП${popPart}`;
        } else if (regionNames.length > 1) {
            suffix = `: все регионы для всех НП${popPart}`;
        } else {
            suffix = `: для всех НП${popPart}`;
        }
    } else {
        const allNpPart = isAllPop ? ' для всех НП' : '';
        if (regionNames.length > 0) {
            suffix = `: ${regionNames.join(', ')}${allNpPart}${popPart}`;
        } else {
            suffix = `: все регионы${allNpPart}${popPart}`;
        }
    }

    return `${baseTitle}${suffix}`;
}

/* ================= ОБЩЕЕ: КНОПКИ ===== */
function ensureTableButtons() {
    state.isChartMode = false;
    state.isAnalyticsMode = false;
    showResPageSize();
    showSettlementButtons();
    showCalculateAllButton();
    showCalculateSelectedButton();
}
/* ================= TABULATOR: ИНИЦИАЛИЗАЦИЯ ================= */
let settlementsTabulator = null;

function getTableEl(id) {
    return document.getElementById(id);
}

function destroyTabulator(instance) {
    if (instance) {
        try { instance.destroy(); } catch (e) { /* ignore */ }
    }
}

function hideLoader() {
    const loader = document.querySelector('.loader-container');
    if (loader) loader.classList.add('loader-container--hidden');
}

// Вспомогательная функция для отрисовки стрелочек сортировки в заголовках
function updateHeaderArrows(instance) {
    if (!instance) return;
    try {
        const el = instance.element;
        el.querySelectorAll('.tabulator-col').forEach(col => {
            const field = col.getAttribute('tabulator-field');
            const titleEl = col.querySelector('.tabulator-col-title');
            if (!titleEl) return;

            const oldArrow = titleEl.querySelector('.sort-arrow');
            if (oldArrow) oldArrow.remove();

            if (field === state.currentSortField) {
                const span = document.createElement('span');
                span.className = 'sort-arrow';
                span.style.marginLeft = '5px';
                span.style.fontSize = '10px';
                span.style.color = '#333';
                span.textContent = state.currentSortOrder === 'asc' ? '▲' : '▼';
                titleEl.appendChild(span);
            }
        });
    } catch (e) {
        console.warn('Не удалось обновить стрелочки сортировки', e);
    }
}

function createSettlementsTabulator(columns, data, options = {}) {
    const el = getTableEl('settlements-table');
    if (!el) { console.error('Таблица settlements-table не найдена'); return null; }

    destroyTabulator(settlementsTabulator);

    if (el.tagName.toLowerCase() === 'table') {
        const div = document.createElement('div');
        div.id = el.id;
        div.className = el.className;
        el.parentNode.replaceChild(div, el);
    }
    const targetEl = getTableEl('settlements-table');
    targetEl.style.display = 'block';
    targetEl.innerHTML = '';

    settlementsTabulator = new Tabulator(targetEl, {
        data: data,
        columns: columns,
        layout: 'fitColumns',
        pagination: false, // Пагинация через ваш старый блок
        selectable: 1,     // Включаем встроенное выделение Tabulator
        placeholder: 'Нет населенных пунктов для отображения',
        ...options
    });

    window.__settlementsTabulator = settlementsTabulator;

    settlementsTabulator.on('tableBuilt', () => {
        hideLoader();
        updateHeaderArrows(settlementsTabulator);
    });

    // ОБЫЧНЫЙ КЛИК
    settlementsTabulator.on('rowClick', function (e, row) {
        const item = row.getData();

        // Принудительно снимаем выделение со всех и выделяем текущую
        settlementsTabulator.deselectRow();
        row.select();

        state.selectedSettlementId = item.id;
        state.selectedSettlementLat = parseFloat(item.lat);
        state.selectedSettlementLon = parseFloat(item.lon);
        state.selectedSettlementArea = parseFloat(item.area) || 1;
        state.selectedSettlementName = item.name || '';

        localStorage.setItem('idNp', String(item.id));

        setSelectedSettlement(item, state.showRatings ? 'rating' : 'table');
        showResPageSize();
        showSettlementButtons();
        ensureTableButtons();
    });

    // ДВОЙНОЙ КЛИК
    settlementsTabulator.on('rowDblClick', function (e, row) {
        const item = row.getData();
        const id = item.id;

        settlementsTabulator.deselectRow();
        row.select();

        if (state.showRatings) {
            openEditModal(id, 'rating', 'rating');
        } else {
            const lat = parseFloat(item.lat);
            const lon = parseFloat(item.lon);
            const area = parseFloat(item.area);
            if (!isNaN(lat) && !isNaN(lon)) {
                state.selectedSettlementId = id;
                state.selectedSettlementLat = lat;
                state.selectedSettlementLon = lon;
                state.selectedSettlementArea = area || 1;
                state.selectedSettlementName = item.name || '';
            }
            openEditModal(id, 'settlement', 'settlements');
        }
    });

    // КЛИК ПО ЗАГОЛОВКУ (ГЛОБАЛЬНАЯ СОРТИРОВКА)
    settlementsTabulator.on('headerClick', function (e, column) {
        const field = column.getField();
        if (!field) return;

        if (state.currentSortField === field) {
            state.currentSortOrder = state.currentSortOrder === 'asc' ? 'desc' : 'asc';
        } else {
            state.currentSortField = field;
            state.currentSortOrder = 'asc';
        }

        state.currentDisplayPage = 0; // Сброс на 1-ю страницу
        rerenderCurrentTable();       // Перерисовка
    });

    return settlementsTabulator;
}

/* ================= РЕНДЕР: ТОЛЬКО НП ================= */
export function renderSettlementsTableOnly(data, total, page, pageSize, keepFilter = false, allowAutoPageJump = false) {
    destroyAnalyticsDashboard();
    const table = getTableEl('settlements-table');
    if (!table) { console.error('Таблица settlements-table не найдена'); return; }
    hideChartContainer();
    state.isChartMode = false;
    table.style.display = 'block';
    hidePlaceholder();

    // ПОКАЗЫВАЕМ СТАРУЮ ПАГИНАЦИЮ
    const oldPc = document.getElementById('settlements-pagination');
    if (oldPc) oldPc.style.display = 'flex';

    const oldT = document.querySelector('.settlements-title'); if (oldT) oldT.remove();
    const title = document.createElement('h3');
    title.className = 'settlements-title';
    title.textContent = buildTableTitle('Таблица населенных пунктов региона', data);
    table.parentNode.insertBefore(title, table);

    let filtered = data;
    if (keepFilter && state.savedFilterField && state.savedFilterValue)
        filtered = filterData(data, state.savedFilterField, state.savedFilterValue, state.savedFilterExact);

    let sorted = [...filtered];
    if (state.currentSortField) {
        sorted.sort((a, b) => {
            let va = a[state.currentSortField] ?? '', vb = b[state.currentSortField] ?? '';
            if (typeof va === 'number' && typeof vb === 'number')
                return state.currentSortOrder === 'asc' ? va - vb : vb - va;
            va = String(va).toLowerCase(); vb = String(vb).toLowerCase();
            return state.currentSortOrder === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
        });
    }

    state.currentSettlementsFiltered = sorted;
    state.originalDataForFilter = data;
    state.originalTotalForFilter = total;

    const pageData = getPageData(sorted, page, pageSize);
    const totalPages = Math.ceil(sorted.length / pageSize);

    const headers = [
        { key: 'id', label: 'ID' },
        { key: 'name', label: 'Название' },
        { key: 'area', label: 'Площадь (км²)' },
        { key: 'region_name', label: 'Регион' },
        { key: 'region_code', label: 'Код региона' },
        { key: 'district_name', label: 'Муниципальное образование' },
        { key: 'lat', label: 'Широта' },
        { key: 'lon', label: 'Долгота' },
        { key: 'population', label: 'Население' },
        { key: 'fias_id', label: 'Код ФИАС' }
    ];

    buildFilterUI(data, headers,
        (f, v, ex) => {
            state.savedFilterField = f; state.savedFilterValue = v; state.savedFilterExact = ex;
            state.currentFilterField = f; state.currentFilterValue = v; state.currentFilterExact = ex;
            state.currentDisplayPage = 0;
            renderSettlementsTableOnly(data, total, 0, pageSize, true);
        },
        () => {
            renderSettlementsTableOnly(state.originalDataForFilter, state.originalTotalForFilter, 0, pageSize, false);
        }
    );

    const columns = headers.map(h => {
        let colOpts = {
            title: h.label,
            field: h.key,
            headerSort: false, // Отключаем встроенную сортировку
            headerTooltip: h.label,
            tooltip: true,
            overflow: 'ellipsis',
            hozAlign: 'left',
            vertAlign: 'middle',
        };

        if (h.key === 'id') {
            colOpts.width = 90;
            colOpts.widthGrow = 0;
            colOpts.hozAlign = 'center';
        } else if (h.key === 'name') {
            colOpts.minWidth = 200;
            colOpts.widthGrow = 2; // Вес названия
        } else {
            colOpts.minWidth = 80;
            colOpts.widthGrow = 1;
            if (h.key === 'lat' || h.key === 'lon') {
                colOpts.width = 90;
                colOpts.widthGrow = 0;

                colOpts.formatter = (cell) => {
                    const v = cell.getValue();
                    return (typeof v === 'number') ? v.toFixed(4) : (v ?? '-');
                };
            }
            if (h.key === 'population' || h.key === 'region_code' || h.key === 'area') {
                colOpts.width = 80;
                colOpts.widthGrow = 0;
            }
        }
        return colOpts;
    });

    createSettlementsTabulator(columns, pageData, {});
    renderSettlementsPagination(sorted.length, page, totalPages, pageSize);

    if (allowAutoPageJump) {
        selectInitialRowInTable(table.querySelector('tbody'), {
            sortedData: sorted, currentPage: page, pageSize, allowAutoPageJump,
            goToPage: (newPage) => {
                state.currentDisplayPage = newPage;
                renderSettlementsTableOnly(data, total, newPage, pageSize, !!(state.savedFilterField && state.savedFilterValue));
            }
        });
    }

    ensureTableButtons();
}

/* ================= РЕНДЕР: ОБЪЕДИНЁННАЯ ================= */
export function renderCombinedTable(data, total, page, pageSize, keepFilter = false, allowAutoPageJump = false) {
    destroyAnalyticsDashboard();
    const table = getTableEl('settlements-table');
    if (!table) { console.error('Таблица settlements-table не найдена'); return; }
    hideChartContainer();
    state.isChartMode = false;
    table.style.display = 'block';
    hidePlaceholder();

    const oldPc = document.getElementById('settlements-pagination');
    if (oldPc) oldPc.style.display = 'flex';

    const oldT = document.querySelector('.settlements-title'); if (oldT) oldT.remove();
    const title = document.createElement('h3');
    title.className = 'settlements-title';
    title.textContent = buildTableTitle('Таблица обеспеченности НП региона', data);
    table.parentNode.insertBefore(title, table);

    let filtered = data;
    if (keepFilter && state.savedFilterField && state.savedFilterValue)
        filtered = filterDataWithRatings(data, state.allRatings, state.savedFilterField, state.savedFilterValue, state.savedFilterExact);

    let sorted = [...filtered];
    if (state.currentSortField)
        sorted = sortDataWithRatings(sorted, state.allRatings, state.currentSortField, state.currentSortOrder);

    state.currentSettlementsFiltered = sorted;
    state.originalDataForFilter = data;
    state.originalTotalForFilter = total;

    const pageData = getPageData(sorted, page, pageSize);
    const totalPages = Math.ceil(sorted.length / pageSize);

    const rankingLabelByKey = {};
    Object.keys(RANKING_COLUMN_LABELS).forEach(db => {
        const key = RANKING_DB_TO_OBJECT_KEY[db] || db;
        rankingLabelByKey[key] = RANKING_COLUMN_LABELS[db];
    });

    const settlementBaseTop = [
        { key: 'id', label: 'ID' },
        { key: 'name', label: 'Название' }
    ];
    const ratingCol = { key: 'rating', label: 'Обеспеченность, %' };

    const RATING_HEADER_ORDER = [
        'rating_mobile', 'rating_lte', 'rating_gsm', 'rating_5g', 'rating_tetra',
        'rating_wifi', 'rating_tv', 'rating_rv', 'rating_satellites',
        'rating_comm_hubs', 'rating_posts', 'rating_focl', 'rating_payphones'
    ];

    const fallbackLabelByKey = {};
    buildRatingGroups().forEach(g => {
        g.fields.forEach(f => { fallbackLabelByKey[f.key] = f.label; });
    });

    const ratingHeaders = [];
    RATING_HEADER_ORDER.forEach(key => {
        let label = rankingLabelByKey[key] || fallbackLabelByKey[key] || key;
        if (!label.endsWith(', %')) label += ', %';
        ratingHeaders.push({ key, label });
    });

    const headers = [...settlementBaseTop, ratingCol, ...ratingHeaders];

    buildFilterUI(data, headers,
        (f, v, ex) => {
            state.savedFilterField = f; state.savedFilterValue = v; state.savedFilterExact = ex;
            state.currentFilterField = f; state.currentFilterValue = v; state.currentFilterExact = ex;
            state.currentDisplayPage = 0;
            renderCombinedTable(data, total, 0, pageSize, true);
        },
        () => {
            renderCombinedTable(state.originalDataForFilter, state.originalTotalForFilter, 0, pageSize, false);
        }
    );

    const flatData = pageData.map(item => {
        const rating = state.allRatings[String(item.id)] || {};
        return { ...item, ...rating };
    });

    const columns = [];
    headers.forEach(h => {
        const isRatingField = h.key === 'rating' || h.key.startsWith('rating_');

        let colOpts = {
            title: h.label,
            field: h.key,
            headerSort: false, // Отключаем встроенную сортировку
            headerTooltip: h.label,
            tooltip: true,
            overflow: 'ellipsis',
            hozAlign: 'left',
            vertAlign: 'middle',
        };

        if (h.key === 'id') {
            colOpts.width = 90;
            colOpts.widthGrow = 0;
            colOpts.hozAlign = 'center';
        } else if (h.key === 'name') {
            colOpts.minWidth = 250;
            colOpts.widthGrow = 4; // Вес названия
        } else {
            colOpts.minWidth = 60;
            colOpts.widthGrow = 1;
            if (isRatingField) {
                colOpts.formatter = (cell) => {
                    const v = cell.getValue();
                    if (v === undefined || v === null) return '-';
                    return v;
                };
            }
        }
        columns.push(colOpts);
    });

    createSettlementsTabulator(columns, flatData, {});
    renderSettlementsPagination(sorted.length, page, totalPages, pageSize);

    if (allowAutoPageJump) {
        selectInitialRowInTable(table.querySelector('tbody'), {
            sortedData: sorted, currentPage: page, pageSize, allowAutoPageJump,
            goToPage: (newPage) => {
                state.currentDisplayPage = newPage;
                renderCombinedTable(data, total, newPage, pageSize, !!(state.savedFilterField && state.savedFilterValue));
            }
        });
    }

    ensureTableButtons();
}

/* ================= ПРОЧИЕ ФУНКЦИИ ================= */
export function refreshCurrentView(settlementId) {
    if (state.isAnalyticsMode) {
        import('./analyticsView.js').then(m => m.renderAnalyticsDashboard());
        return;
    }
    const pageSize = state.settlementsData.pageSize || 100;
    if (state.isChartMode) {
        import('./chartView.js').then(({ showChartContainer, createRatingChart }) => {
            const chartData = state.settlementsData.items.map(it => {
                const r = state.allRatings[String(it.id)] || {};
                return {
                    id: it.id, name: it.name, region_name: it.region_name,
                    district_name: it.district_name, population: it.population,
                    rating: r.rating || 0
                };
            });
            chartData.sort((a, b) => (b.rating || 0) - (a.rating || 0));
            showChartContainer();
            createRatingChart(chartData, state.chartType);
        });
        return;
    }

    if (window.__settlementsTabulator && settlementId !== undefined && settlementId !== null) {
        const targetId = String(settlementId);
        const rows = window.__settlementsTabulator.getRows();
        window.__settlementsTabulator.deselectRow();
        const target = rows.find(r => String(r.getData().id) === targetId);
        if (target) {
            target.select();
            target.scrollTo();
        }
        return;
    }

    const keepFilter = !!(state.savedFilterField && state.savedFilterValue);
    const fn = state.showRatings ? renderCombinedTable : renderSettlementsTableOnly;
    fn(state.originalDataForFilter, state.originalTotalForFilter, state.currentDisplayPage, pageSize, keepFilter);
}

export function jumpToSettlementInTable(settlementId) {
    if (!settlementId) return;
    const targetId = String(settlementId).trim();
    const fullData = state.currentSettlementsFiltered || [];
    if (!fullData.length) { renderPopup('Таблица пуста'); return; }

    let globalIndex = -1;
    for (let i = 0; i < fullData.length; i++) {
        if (String(fullData[i].id) === targetId) { globalIndex = i; break; }
    }
    if (globalIndex === -1) { renderPopup('НП не найден в текущей таблице'); return; }

    if (!window.__settlementsTabulator) return;

    const pageSize = state.settlementsData.pageSize || 100;
    const targetPage = Math.floor(globalIndex / pageSize);

    if (targetPage !== state.currentDisplayPage) {
        state.currentDisplayPage = targetPage;
        const keepFilter = !!(state.savedFilterField && state.savedFilterValue);
        const fn = state.showRatings ? renderCombinedTable : renderSettlementsTableOnly;

        fn(state.originalDataForFilter, state.originalTotalForFilter, targetPage, pageSize, keepFilter, false);

        setTimeout(() => {
            if (window.__settlementsTabulator) {
                const rows = window.__settlementsTabulator.getRows();
                window.__settlementsTabulator.deselectRow();
                const target = rows.find(r => String(r.getData().id) === targetId);
                if (target) {
                    target.select();
                    target.scrollTo();
                }
            }
        }, 100);
        return;
    }

    const rows = window.__settlementsTabulator.getRows();
    window.__settlementsTabulator.deselectRow();
    const target = rows.find(r => String(r.getData().id) === targetId);

    if (target) {
        target.select();
        target.scrollTo();
        const item = target.getData();
        state.selectedSettlementId = item.id;
        state.selectedSettlementLat = parseFloat(item.lat);
        state.selectedSettlementLon = parseFloat(item.lon);
        state.selectedSettlementArea = parseFloat(item.area) || 1;
        state.selectedSettlementName = item.name || '';
        setSelectedSettlement(item, state.showRatings ? 'rating' : 'table');
    } else {
        renderPopup('НП не найден на текущей странице');
    }
}
/* ================= УТИЛИТЫ ДЛЯ TABULATOR ================= */
function makeColumn(key, label, opts = {}) {
    return {
        title: label,
        field: key,
        sorter: opts.sorter || 'string',
        hozAlign: opts.hozAlign || 'left',
        formatter: opts.formatter,
        headerFilter: opts.headerFilter,
        ...opts
    };
}

/* ================= РЕНДЕР: ТОЛЬКО НП ================= */
function buildFilterUI(allData, headers, onApply, onReset) {
    const tc = document.querySelector('.table__rating');
    if (!tc) return null;
    const old = document.querySelector('.filter-container'); if (old) old.remove();
    const fc = document.createElement('div'); fc.className = 'filter-container';
    const fd = document.createElement('div'); fd.className = 'filter-field-group';
    const fl = document.createElement('label'); fl.textContent = 'Поле для фильтрации'; fl.className = 'filter-label';
    const fs = document.createElement('select'); fs.className = 'filter-field-select';
    const none = document.createElement('option'); none.value = ''; none.textContent = '-- Выберите поле --';
    fs.appendChild(none);
    headers.forEach(h => {
        const o = document.createElement('option'); o.value = h.key; o.textContent = h.label; fs.appendChild(o);
    });
    fs.value = state.savedFilterField || 'name';
    fd.append(fl, fs); fc.appendChild(fd);
    const vd = document.createElement('div'); vd.className = 'filter-value-group';
    const vl = document.createElement('label'); vl.textContent = 'Значение'; vl.className = 'filter-label';
    const vi = document.createElement('input'); vi.className = 'filter-value-input'; vi.type = 'text'; vi.placeholder = 'Введите значение...';
    if (state.savedFilterValue) vi.value = state.savedFilterValue;
    vd.append(vl, vi); fc.appendChild(vd);
    const ed = document.createElement('div'); ed.className = 'filter-exact-group';
    const ec = document.createElement('input'); ec.type = 'checkbox'; ec.className = 'filter-exact-checkbox'; ec.checked = state.savedFilterExact;
    const el = document.createElement('label'); el.textContent = 'Точное совпадение';
    ed.append(ec, el); fc.appendChild(ed);
    const bd = document.createElement('div'); bd.className = 'filter-buttons-group';
    const ab = document.createElement('button'); ab.textContent = 'Применить'; ab.className = 'filter-apply-btn';
    const rb = document.createElement('button'); rb.textContent = 'Сбросить'; rb.className = 'filter-reset-btn';
    bd.append(ab, rb); fc.appendChild(bd);
    ab.addEventListener('click', () => {
        const f = fs.value, v = vi.value, ex = ec.checked;
        if (f && v) onApply(f, v, ex);
    });
    rb.addEventListener('click', () => {
        state.savedFilterField = ''; state.savedFilterValue = ''; state.savedFilterExact = false;
        state.currentFilterField = ''; state.currentFilterValue = ''; state.currentFilterExact = false;
        state.currentDisplayPage = 0;
        fs.value = ''; vi.value = ''; ec.checked = false;
        if (settlementsTabulator) settlementsTabulator.clearFilter(true);
        onReset();
    });
    tc.prepend(fc);
    return { fs, vi, ec };
}



export function rerenderCurrentTable() {
    const pageSize = state.settlementsData.pageSize || 100;
    const keepFilter = !!(state.savedFilterField && state.savedFilterValue);
    const fn = state.showRatings ? renderCombinedTable : renderSettlementsTableOnly;
    fn(state.originalDataForFilter, state.originalTotalForFilter, state.currentDisplayPage, pageSize, keepFilter);
}

export function resetChartUIState() {
    const fg = document.getElementById('format-controls-group'); if (fg) fg.remove();
    const tt = document.getElementById('chart-item-tooltip');    if (tt) tt.remove();
    showSelectedSettlementBlock();
}


export function selectInitialRowInTable(tbody, options = {}) {
    if (!tbody) return false;
    const storedId = lsGet(LS_KEYS.idNp, null);
    const targetId = storedId ? String(storedId).trim() : null;
    if (!targetId) return false;
    for (const tr of tbody.querySelectorAll('tr')) {
        if (String(tr.dataset.id) === targetId) { tr.click(); return true; }
    }
    return false;
}

export function setupDoubleClickHandler() {
    // В Tabulator-режиме обрабатывается внутри createSettlementsTabulator
}

export function renderSettlementsPagination(total, currentPage, totalPages, pageSize) {
    const container = document.getElementById('settlements-pagination');
    if (!container) return;

    // ЖЕСТКО ПОКАЗЫВАЕМ КОНТЕЙНЕР И СБРАСЫВАЕМ СТИЛИ
    container.style.cssText = 'display:flex !important; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; padding:10px 0;';

    container.innerHTML = '';

    const info = document.createElement('div');
    info.className = 'pagination-info';
    info.textContent = `Всего НП: ${total}, Страница ${currentPage + 1} из ${totalPages || 1}`;
    container.appendChild(info);

    const ctrls = document.createElement('div');
    ctrls.className = 'pagination-controls';
    ctrls.style.cssText = 'display:flex; align-items:center; gap:6px;';

    const prevBtn = document.createElement('button');
    prevBtn.textContent = '◀'; prevBtn.className = 'pagination-btn';
    prevBtn.disabled = currentPage === 0;
    prevBtn.addEventListener('click', () => {
        if (currentPage > 0) {
            state.currentDisplayPage = currentPage - 1;
            rerenderCurrentTable();
        }
    });
    ctrls.appendChild(prevBtn);

    const pageInput = document.createElement('input');
    pageInput.type = 'number'; pageInput.className = 'page-input';
    pageInput.min = 1; pageInput.max = totalPages || 1;
    pageInput.value = currentPage + 1;
    pageInput.style.cssText = 'width:40px; text-align:center;';
    pageInput.addEventListener('change', function () {
        let v = parseInt(this.value);
        if (isNaN(v) || v < 1) v = 1;
        if (v > totalPages) v = totalPages || 1;
        this.value = v;
        const idx = v - 1;
        if (idx !== currentPage) {
            state.currentDisplayPage = idx;
            rerenderCurrentTable();
        }
    });
    ctrls.appendChild(pageInput);

    const nextBtn = document.createElement('button');
    nextBtn.textContent = '▶'; nextBtn.className = 'pagination-btn';
    nextBtn.disabled = currentPage >= totalPages - 1 || totalPages === 0;
    nextBtn.addEventListener('click', () => {
        if (currentPage < totalPages - 1) {
            state.currentDisplayPage = currentPage + 1;
            rerenderCurrentTable();
        }
    });
    ctrls.appendChild(nextBtn);

    const ps = document.createElement('select');
    ps.className = 'page-size-select';
    ps.style.cssText = 'min-width:50px; padding:4px 8px;';
    [10, 25, 50, 100, 200, 500].forEach(s => {
        const o = document.createElement('option');
        o.value = s; o.textContent = s;
        if (s === pageSize) o.selected = true;
        ps.appendChild(o);
    });
    ps.addEventListener('change', function () {
        state.settlementsData.pageSize = parseInt(this.value);
        state.currentDisplayPage = 0;
        rerenderCurrentTable();
    });
    ctrls.appendChild(ps);
    container.appendChild(ctrls);
}
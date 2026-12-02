'use strict';

// ==================== Прогресс расчёта ====================

let modalEl = null;
let cancelHandler = null;

export function showCalcProgressModal() {
    hideCalcProgressModal();

    modalEl = document.createElement('div');
    modalEl.className = 'calc-progress-modal';
    modalEl.innerHTML = `
        <div class="calc-progress-modal__backdrop"></div>
        <div class="calc-progress-modal__dialog" role="dialog" aria-modal="true">
            <div class="calc-progress-modal__title">Расчёт обеспеченности регионов</div>
            <div class="calc-progress-modal__region" id="calc-progress-region">—</div>
            <div class="calc-progress-modal__counter" id="calc-progress-counter"></div>
            <div class="calc-progress-modal__bar">
                <div class="calc-progress-modal__bar-fill" id="calc-progress-bar-fill"></div>
            </div>
            <div class="calc-progress-modal__actions">
                <button type="button" class="grid-btn calc-progress-modal__cancel" id="calc-progress-cancel">
                    Отмена
                </button>
            </div>
        </div>
    `;
    document.body.appendChild(modalEl);

    document.getElementById('calc-progress-cancel').addEventListener('click', () => {
        if (cancelHandler) cancelHandler();
    });

    return modalEl;
}

export function updateCalcProgress({ regionName, current, total }) {
    if (!modalEl) return;
    const nameEl = modalEl.querySelector('#calc-progress-region');
    const counterEl = modalEl.querySelector('#calc-progress-counter');
    const fillEl = modalEl.querySelector('#calc-progress-bar-fill');

    if (nameEl) nameEl.textContent = regionName || '—';
    if (counterEl) counterEl.textContent = `${current} из ${total}`;
    if (fillEl) fillEl.style.width = `${(current / total) * 100}%`;
}

export function setCalcProgressCancelHandler(handler) {
    cancelHandler = handler;
}

export function hideCalcProgressModal() {
    if (modalEl) {
        modalEl.remove();
        modalEl = null;
    }
    cancelHandler = null;
}

export function isCalcProgressModalOpen() {
    return !!modalEl;
}

// ==================== Итоговый попап ====================

export function showCalcResultPopup({ succeeded, failed, aborted, total }) {
    const existing = document.getElementById('calc-result-popup');
    if (existing) existing.remove();

    const popup = document.createElement('div');
    popup.id = 'calc-result-popup';
    popup.className = 'calc-result-popup';

    let titleText = 'Расчёт завершён';
    let titleClass = 'calc-result-popup__title--ok';
    if (aborted) {
        titleText = 'Расчёт отменён';
        titleClass = 'calc-result-popup__title--warn';
    } else if (failed.length) {
        titleText = 'Расчёт завершён с ошибками';
        titleClass = 'calc-result-popup__title--err';
    }

    const okList = succeeded.length
        ? `<ul class="calc-result-popup__list">${succeeded
            .map(s => `<li>${escapeHtml(s.regionName)}</li>`)
            .join('')}</ul>`
        : '<div class="calc-result-popup__empty">Нет успешно пересчитанных регионов</div>';

    const failList = failed.length
        ? `<div class="calc-result-popup__subtitle">Ошибки:</div>
           <ul class="calc-result-popup__list calc-result-popup__list--err">${failed
            .map(f => `<li>✗ ${escapeHtml(f.regionName)}</li>`)
            .join('')}</ul>`
        : '';

    popup.innerHTML = `
        <div class="calc-result-popup__dialog" role="dialog" aria-modal="true">
            <div class="calc-result-popup__title ${titleClass}">${titleText}</div>
            <div class="calc-result-popup__counter">
                Успешно: <b>${succeeded.length}</b> из <b>${total}</b>
                ${failed.length ? ` · Ошибок: <b>${failed.length}</b>` : ''}
            </div>
            <div class="calc-result-popup__subtitle">Пересчитанные регионы:</div>
            ${okList}
            ${failList}
            <div class="calc-result-popup__actions">
                <button type="button" class="grid-btn" id="calc-result-popup-close">Закрыть</button>
            </div>
        </div>
    `;

    document.body.appendChild(popup);

    const close = () => popup.remove();
    popup.querySelector('#calc-result-popup-close').addEventListener('click', close);
    popup.addEventListener('click', (e) => {
        if (e.target === popup) close();
    });
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}
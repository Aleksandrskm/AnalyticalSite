'use strict';
import { state } from '../core/state.js';
import { postRatingRegion } from '../db.js';
import { getSelectedRegions } from '../ui/form.js';
import {
    showCalcProgressModal,
    updateCalcProgress,
    hideCalcProgressModal,
    setCalcProgressCancelHandler,
    showCalcResultPopup,
} from '../ui/modals/calcProgressModal.js';

let isRunning = false;

function getRegionName(regionId) {
    const opt = document.querySelector(`#region option[value="${regionId}"]`);
    return opt ? opt.textContent : String(regionId);
}

function getConfigurationID() {
    const id = state.configurationId ?? state.configurationID ?? 1;
    console.log('▶ configurationID =', id);
    return id;
}

function highlightRegionSelect() {
    const sel = document.getElementById('region');
    if (!sel) return;
    sel.classList.add('form-error');
    sel.focus();
    setTimeout(() => sel.classList.remove('form-error'), 2000);
}

export async function handleCalculateRatingsRegionButton() {
    if (isRunning) return;

    const regions = getSelectedRegions();
    if (!regions.length) {
        highlightRegionSelect();
        return;
    }

    isRunning = true;
    let aborted = false;

    showCalcProgressModal();
    setCalcProgressCancelHandler(() => {
        aborted = true;
    });

    const total = regions.length;
    const configurationID = getConfigurationID();
    const succeeded = [];
    const failed = [];

    try {
        for (let i = 0; i < regions.length; i++) {
            if (aborted) break;

            const regionId = regions[i];
            const regionName = getRegionName(regionId);

            updateCalcProgress({ regionName, current: i + 1, total });

            try {
                const res = await postRatingRegion(regionId, configurationID);

                if (res && (res.success === false || res.error)) {
                    throw new Error(res.error || 'Сервер вернул ошибку');
                }

                succeeded.push({ regionId, regionName });
            } catch (err) {
                console.error(`Ошибка расчёта региона ${regionName}:`, err);
                failed.push({ regionId, regionName, error: err });
            }
        }
    } finally {
        hideCalcProgressModal();
        isRunning = false;
    }

    showCalcResultPopup({ succeeded, failed, aborted, total });
}
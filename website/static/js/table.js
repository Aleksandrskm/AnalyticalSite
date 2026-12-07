import {editRow, deleteRow, insertRow, postJSON, getRowsTable, getDbNames, getTableNames ,changeDescriptions} from './db.js';
import { Modal } from "./Modal.js";
import {Loader} from "./Loader.js";
import { showReportModal, generateReportByFormat as generateReportByFormatUtil } from './report.js';

// Функция для фильтрации данных с поддержкой точного совпадения
function filterData(data, field, value, exactMatch = false) {
  if (!value || !field) return data;

  return data.filter(row => {
    const cellValue = row[field];
    if (cellValue === null || cellValue === undefined) return false;

    if (exactMatch) {
      const strValue = String(cellValue).toLowerCase();
      const searchValue = String(value).toLowerCase();
      return strValue === searchValue;
    } else {
      const strValue = String(cellValue).toLowerCase();
      const searchValue = String(value).toLowerCase();
      return strValue.includes(searchValue);
    }
  });
}

export function table(){
  const loader = new Loader('.loader-container');

  let currentTableData = [];
  let currentColumnsInfo = [];
  let currentTableName = '';
  let currentRusName = '';
  let currentFilteredData = null;
  let currentDbName = 'KA';
  let currentTableNamesData = {};

  // Обертка для функции generateReportByFormat с передачей loader
  const generateReportByFormat = (tableName, rusName, columnsInfo, allRows, format) => {
    return generateReportByFormatUtil(tableName, rusName, columnsInfo, allRows, format, loader);
  };

  // Обертка для функции showReportModal
  const showReportModalWrapper = (tableName, rusName, columnsInfo, allRows) => {
    showReportModal(tableName, rusName, columnsInfo, allRows, loader, generateReportByFormat);
  };

  // ==================== ФУНКЦИЯ ДЛЯ ПОСТРОЕНИЯ НАВИГАЦИИ ====================

  function buildNavigation(tableNamesData) {
    const nav = document.querySelector('.container__nav');
    if (!nav) return;

    nav.innerHTML = '';

    // Строим меню - tableNamesData теперь массив объектов с полями section и tables
    for (const sectionData of tableNamesData) {
      const filteredTables = sectionData.tables || [];

      if (filteredTables.length === 0) continue;

      const elemSection = document.createElement('div');
      const nameSection = document.createElement('span');
      nameSection.classList.add('menu-section');
      // Используем поле section для заголовка
      nameSection.innerText = sectionData.section;
      elemSection.append(nameSection);

      for (const tableInfo of filteredTables) {
        const nameTable = document.createElement('div');
        nameTable.classList.add('container__nav__el');
        nameTable.append(tableInfo.name_rus);
        nameTable.setAttribute("id", tableInfo.name_eng);
        // Сохраняем название БД в data-атрибуте
        nameTable.dataset.dbName = tableInfo.db_name;
        elemSection.append(nameTable);
      }
      nav.append(elemSection);

      elemSection.addEventListener('click', (e) => {
        const target = e.target.closest('.container__nav__el');
        if (!target) return;

        const trsNavMenu = document.querySelectorAll('.container__nav__el');
        trsNavMenu.forEach((trMenu) => {
          if (trMenu === target) {
            trMenu.style = 'background-color: #B5B8B1';
            // Получаем название БД из data-атрибута
            const dbName = target.dataset.dbName || 'KA';
            console.log(target.id, target.innerHTML, 'DB:', dbName);
            createTable(target.id, target.innerHTML, dbName);
          } else {
            trMenu.style = '';
          }
        });
      });
    }
  }

  // ==================== ФУНКЦИЯ ДЛЯ ЗАГРУЗКИ СТРУКТУРЫ ТАБЛИЦ ====================

  async function loadTableStructure() {
    try {
      loader.show('Загрузка структуры таблиц...');

      const structureData = await getTableNames(); // без параметра db_name

      // Сохраняем полные данные (это массив)
      currentTableNamesData = structureData;

      // Строим навигацию
      buildNavigation(structureData);

      console.log('Загружена структура таблиц');
      loader.close();
    } catch (error) {
      console.error('Ошибка загрузки структуры:', error);
      loader.close();
    }
  }

  // Функция для отображения сообщения об отсутствии таблицы
  function showTableNotFound(containerContent, tableName) {
    containerContent.innerHTML = '';

    const messageDiv = document.createElement('div');
    messageDiv.style.padding = '20px';
    messageDiv.style.textAlign = 'center';
    messageDiv.style.fontSize = '18px';
    messageDiv.style.color = '#666';
    messageDiv.innerHTML = `<h3>В данный момент таблица отсутствует</h3>`;
    containerContent.appendChild(messageDiv);
  }

  // Функция для создания компонента фильтрации
  function createFilterComponent(container, columnsInfo, onFilterApply, onFilterReset) {
    let filterContainer = container.querySelector('.filter-container');
    if (filterContainer) {
      filterContainer.remove();
    }

    filterContainer = document.createElement('div');
    filterContainer.className = 'filter-container';
    filterContainer.innerHTML = `
      <div class="filter-field">
        <label>Поле для фильтрации</label>
        <select class="filter-field-select">
          <option value="">-- Выберите поле --</option>
          ${columnsInfo.map(col => `
            <option value="${col.name}">${col.description || col.name}</option>
          `).join('')}
        </select>
      </div>
      
      <div class="filter-value">
        <label>Значение</label>
        <input type="text" class="filter-value-input" placeholder="Введите значение...">
      </div>

      <div class="filter-exact-match">
        <label>
          <input type="checkbox" class="filter-exact-checkbox">
          Точное совпадение
        </label>
      </div>
      
      <div class="filter-buttons">
        <button class="filter-apply-btn">Применить</button>
        <button class="filter-reset-btn">Сбросить</button>
      </div>
    `;

    const fieldSelect = filterContainer.querySelector('.filter-field-select');
    const valueInput = filterContainer.querySelector('.filter-value-input');
    const exactCheckbox = filterContainer.querySelector('.filter-exact-checkbox');
    const applyBtn = filterContainer.querySelector('.filter-apply-btn');
    const resetBtn = filterContainer.querySelector('.filter-reset-btn');

    applyBtn.addEventListener('click', () => {
      const field = fieldSelect.value;
      const value = valueInput.value;
      const exactMatch = exactCheckbox.checked;
      if (field && value) {
        onFilterApply(field, value, exactMatch);
      }
    });

    resetBtn.addEventListener('click', () => {
      fieldSelect.value = '';
      valueInput.value = '';
      exactCheckbox.checked = false;
      onFilterReset();
    });

    container.appendChild(filterContainer);
  }

  // Функция для создания кнопок таблицы
  function createButtonsTable(tableScroll, result, tableRow, rusName, tableName, hasData) {
    const btns = document.querySelector('.table-buttons');
    if (btns) {
      btns.remove();
    }

    const buttons = document.createElement('div');
    buttons.classList = 'table-buttons';
    buttons.innerHTML = `<button class="insert">Добавить</button>`
    buttons.innerHTML += `<button class="edit">Редактировать</button>`;
    buttons.innerHTML += `<button class="copy">Добавить с копированием</button>`;
    buttons.innerHTML += `<button class="delete">Удалить</button>`;
    buttons.innerHTML += `<button class="report">Отчет</button>`;
    buttons.innerHTML += `<button class="maps">Показать карту</button>`;
    tableScroll.parentElement.append(buttons);

    const btnInsert = document.querySelector('.insert');
    const btnEdit = document.querySelector('.edit');
    const btnCopy = document.querySelector('.copy');
    const btnDelete = document.querySelector('.delete');
    const btnReport = document.querySelector('.report');
    const btmMap = document.querySelector('.maps');

    btnInsert.disabled = false;
    btnReport.disabled = false;
    btmMap.disabled = true;

    if (!hasData || !result.total_rows_count) {
      btnEdit.disabled = true;
      btnCopy.disabled = true;
      btnDelete.disabled = true;
      btmMap.disabled = true;
    } else {
      btnEdit.disabled = false;
      btnCopy.disabled = false;
      btnDelete.disabled = false;
    }

    const modalParent = document.querySelector('.column2_vi');

    if (!modalParent) {
      console.error('Modal parent (.column2_vi) not found');
      return;
    }

    const oldModals = modalParent.querySelectorAll('.modal:not(#myModal):not(#modal__sql)');
    oldModals.forEach(modal => modal.remove());

    const modalDelete = new Modal(modalParent, 'delete', 0, result.columns_info, tableRow, deleteRow, result, rusName, tableName, currentDbName);
    const modalInser = new Modal(modalParent, 'insert', result.columns_info.length, result.columns_info, tableRow, insertRow, result, rusName, tableName, currentDbName);
    const modalCopy = new Modal(modalParent, 'copy', result.columns_info.length, result.columns_info, tableRow, insertRow, result, rusName, tableName, currentDbName);
    const modalEdit = new Modal(modalParent, 'edit', result.columns_info.length, result.columns_info, tableRow, editRow, result, rusName, tableName, currentDbName);

    btnReport.addEventListener('click', () => {
      generateReport(tableName, rusName, result.columns_info);
    });

    btnDelete.addEventListener('click', () => {
      modalDelete.createModal(createTable);
    });

    btnCopy.addEventListener('click', () => {
      modalCopy.createModal(createTable);
    });

    btnEdit.addEventListener('click', () => {
      modalEdit.createModal(createTable);
    });

    btnInsert.addEventListener('click', () => {
      modalInser.createModal(createTable);
    });
  }

  // Функция для отображения таблицы с данными
  function renderTableData(containerContent, data, columnsInfo, result, rusName, tableName, hasData) {
    let tableWrapper = containerContent.querySelector('.table-wrapper');
    if (!tableWrapper) {
      tableWrapper = document.createElement('div');
      tableWrapper.classList.add('table-wrapper');
      containerContent.appendChild(tableWrapper);
    }

    const tableScroll = document.createElement('div');
    tableScroll.classList.add('table-scroll');

    const table = document.createElement('table');
    table.classList.add('mainTable');

    const thead = document.createElement('thead');
    const headerRow = document.createElement('tr');
    columnsInfo.forEach(column => {
      const th = document.createElement('th');
      th.scope = "col";
      th.innerHTML = column.description || column.name;
      headerRow.append(th);
    });
    thead.append(headerRow);
    table.append(thead);

    const tbody = document.createElement('tbody');

    if (data.length === 0) {
      const emptyRow = document.createElement('tr');
      const emptyCell = document.createElement('td');
      emptyCell.colSpan = columnsInfo.length;
      emptyCell.textContent = 'Нет данных, соответствующих фильтру';
      emptyCell.classList.add('empty-table-message');
      emptyRow.appendChild(emptyCell);
      tbody.appendChild(emptyRow);
    } else {
      data.forEach((row, rowIndex) => {
        const tableRow = document.createElement('tr');
        let rowsIndex = 0;
        for (let field in row) {
          const cell = document.createElement('td');
          if (typeof row[field] === 'number' && !Number.isInteger(row[field])) {
            cell.innerText = row[field].toFixed(6);
          } else {
            cell.innerText = row[field];
          }

          if (rowsIndex === 0) {
            cell.setAttribute('data-key', 'ID');
            ++rowsIndex;
          }
          tableRow.appendChild(cell);
        }

        tableRow.addEventListener('click', (e) => {
          const trs = document.querySelectorAll('.mainTable tbody tr');
          trs.forEach(tr => tr.style.backgroundColor = '');
          tableRow.style.backgroundColor = '#B5B8B1';
          createButtonsTable(tableScroll, result, tableRow, rusName, tableName, hasData);
        });

        tbody.appendChild(tableRow);
      });
    }

    table.appendChild(tbody);
    tableScroll.appendChild(table);

    tableWrapper.innerHTML = '';
    tableWrapper.appendChild(tableScroll);

    const trs = document.querySelectorAll('.mainTable tbody tr');
    if (trs.length > 0 && data.length > 0) {
      trs[trs.length - 1].style.backgroundColor = '#B5B8B1';
      createButtonsTable(tableScroll, result, trs[trs.length - 1], rusName, tableName, hasData);
    } else {
      createButtonsTable(tableScroll, result, null, rusName, tableName, false);
    }

    let filterInfo = document.querySelector('.filter-info');
    if (!filterInfo) {
      filterInfo = document.createElement('div');
      filterInfo.className = 'filter-info';
      const filterContainer = document.querySelector('#filter-container');
      if (filterContainer) {
        filterContainer.appendChild(filterInfo);
      }
    }
    filterInfo.textContent = `Найдено записей: ${data.length} из ${currentTableData.length}`;
  }

  // функция в которую передается название выбранной таблицы и на его основе создается таблица
  function createTable(engName, rusName, dbName) {
    const containerContent = document.querySelector('.container_content');
    if (!containerContent) return;

    // Устанавливаем текущую БД из переданной
    if (dbName) {
      currentDbName = dbName;
    }

    currentTableData = [];
    currentColumnsInfo = [];
    currentTableName = '';
    currentRusName = '';
    currentFilteredData = null;

    const reportModal = document.getElementById('reportFormatModal');
    if (reportModal) {
      reportModal.remove();
    }

    loader.show('Загрузка таблицы...');

    let data = { name: engName };

    postJSON(data, currentDbName).then(result => {
      console.log(result)
      loader.close();
      if (result === undefined || result === null) {
        showTableNotFound(containerContent, engName);
      } else {
        generateTable(result, rusName, engName);
      }
    }).catch(error => {
      console.error('Ошибка загрузки таблицы:', error);
      loader.close();
      showTableNotFound(containerContent, engName);
    });
  }

  // Функция для обработки фильтрации
  function handleFilterApply(field, value, exactMatch, result, rusName, tableName) {
    if (!currentTableData.length) return;

    const filteredData = filterData(currentTableData, field, value, exactMatch);
    currentFilteredData = filteredData;
    const containerContent = document.querySelector('.container_content');
    const hasData = filteredData.length > 0;
    renderTableData(containerContent, filteredData, currentColumnsInfo, result, rusName, tableName, hasData);
  }

  // Функция для сброса фильтра
  function handleFilterReset(result, rusName, tableName) {
    if (!currentTableData.length) return;

    currentFilteredData = null;
    const containerContent = document.querySelector('.container_content');
    const filterContainer = document.querySelector('#filter-container');
    const filterInfo = document.querySelector('.filter-info');
    if (filterInfo) {
      filterInfo.remove();
    }

    if (filterContainer) {
      const fieldSelect = filterContainer.querySelector('.filter-field-select');
      const valueInput = filterContainer.querySelector('.filter-value-input');
      const exactCheckbox = filterContainer.querySelector('.filter-exact-checkbox');
      if (fieldSelect) fieldSelect.value = '';
      if (valueInput) valueInput.value = '';
      if (exactCheckbox) exactCheckbox.checked = false;
    }

    const hasData = currentTableData.length > 0;
    renderTableData(containerContent, currentTableData, currentColumnsInfo, result, rusName, tableName, hasData);
  }

  // Функция для создания SQL модального окна с табличным видом (с русским наименованием)
  function createSqlModal(result, tableName, rusName) {
    const modalSql = document.querySelector('#modal__sql');
    if (!modalSql) return;

    const oldCloseBtn = modalSql.querySelector('.modal__closes');
    if (oldCloseBtn) {
      oldCloseBtn.remove();
    }

    modalSql.style.display = 'block';

    const modalData = modalSql.querySelector('.modal_data');
    modalData.innerHTML = '';

    // --- ДИНАМИЧЕСКОЕ ДОБАВЛЕНИЕ СТИЛЕЙ ДЛЯ МОДАЛКИ УВЕДОМЛЕНИЯ ---
    if (!document.getElementById('confirm-modal-styles')) {
      const style = document.createElement('style');
      style.id = 'confirm-modal-styles';
      style.textContent = `
        @keyframes confirmFadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes confirmPopIn {
          from { opacity: 0; transform: scale(0.95); }
          to { opacity: 1; transform: scale(1); }
        }
        .confirm-modal-overlay {
          position: fixed;
          inset: 0;
          background: rgba(10, 20, 40, 0.45);
          backdrop-filter: blur(2px);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 100000;
          padding: 20px;
          animation: confirmFadeIn 0.18s ease-out;
        }
        .confirm-modal {
          background: #ffffff;
          border-radius: 12px;
          box-shadow: 0 20px 50px rgba(0, 0, 0, 0.25), 0 0 0 1px rgba(0, 0, 0, 0.05);
          padding: 24px;
          max-width: 400px;
          width: 100%;
          animation: confirmPopIn 0.2s ease-out;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
        }
        .confirm-modal__title {
          font-size: 18px;
          font-weight: 800;
          color: #1e3a8a;
          margin-bottom: 12px;
        }
        .confirm-modal__message {
          font-size: 14px;
          color: #4b5563;
          line-height: 1.45;
          margin-bottom: 24px;
          white-space: pre-line;
        }
        .confirm-modal__actions {
          display: flex;
          justify-content: flex-end;
          gap: 12px;
          flex-wrap: wrap;
        }
        .confirm-modal__btn {
          padding: 10px 18px;
          border-radius: 6px;
          font-size: 14px;
          font-weight: 600;
          cursor: pointer;
          border: 1.5px solid transparent;
          transition: all 0.15s ease;
          font-family: inherit;
        }
        .confirm-modal__btn--yes {
          background: #2563eb;
          border-color: #1d4ed8;
          color: #ffffff;
          box-shadow: 0 4px 10px rgba(37, 99, 235, 0.25);
        }
        .confirm-modal__btn--yes:hover {
          background: #1d4ed8;
        }
      `;
      document.head.appendChild(style);
    }
    // -------------------------------------------------------------

    // Функция для отображения уведомления
    function showConfirmModal(title, message, isError = false) {
      const overlay = document.createElement('div');
      overlay.className = 'confirm-modal-overlay';

      const modal = document.createElement('div');
      modal.className = 'confirm-modal';

      const titleEl = document.createElement('div');
      titleEl.className = 'confirm-modal__title';
      titleEl.textContent = title;
      if (isError) {
        titleEl.style.color = '#b91c1c'; // Красный для ошибок
      }

      const messageEl = document.createElement('div');
      messageEl.className = 'confirm-modal__message';
      messageEl.textContent = message;

      const actions = document.createElement('div');
      actions.className = 'confirm-modal__actions';

      const btnYes = document.createElement('button');
      btnYes.className = 'confirm-modal__btn confirm-modal__btn--yes';
      btnYes.textContent = 'ОК';
      if (isError) {
        btnYes.style.backgroundColor = '#b91c1c';
        btnYes.style.borderColor = '#991b1b';
      }

      const closeModal = () => {
        if (overlay.parentNode) {
          document.body.removeChild(overlay);
        }
      };

      btnYes.addEventListener('click', closeModal);
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeModal();
      });

      actions.appendChild(btnYes);
      modal.appendChild(titleEl);
      modal.appendChild(messageEl);
      modal.appendChild(actions);
      overlay.appendChild(modal);
      document.body.appendChild(overlay);
    }

    const tableScrollContainer = document.createElement('div');
    tableScrollContainer.classList.add('sql-modal-table-scroll');
    tableScrollContainer.style.maxHeight = '400px';
    tableScrollContainer.style.overflow = 'auto';

    const table = document.createElement('table');
    table.classList.add('sql-structure-table');
    table.style.width = '100%';
    table.style.borderCollapse = 'collapse';
    table.style.fontSize = '13px';
    table.style.border = '1px solid black';

    const thead = document.createElement('thead');
    const headerRow = document.createElement('tr');
    headerRow.style.backgroundColor = '#f5f5f5';
    headerRow.style.borderBottom = '1px solid black';

    const headers = ['№', 'Поле (БД)', 'Русское наименование', 'Тип данных', 'Null', 'Первичный ключ', 'Уникальность'];
    headers.forEach(headerText => {
      const th = document.createElement('th');
      th.textContent = headerText;
      th.style.padding = '10px 8px';
      th.style.textAlign = 'left';
      th.style.fontWeight = 'bold';
      th.style.border = '1px solid black';
      th.style.backgroundColor = '#f0f0f0';
      headerRow.appendChild(th);
    });
    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    const inputElements = [];

    result.columns_info.forEach((column, index) => {
      const row = document.createElement('tr');
      row.style.borderBottom = '1px solid black';

      const numCell = document.createElement('td');
      numCell.textContent = (index + 1).toString();
      numCell.style.padding = '8px';
      numCell.style.border = '1px solid black';
      numCell.style.textAlign = 'left';
      numCell.style.fontWeight = 'bold';

      const nameCell = document.createElement('td');
      nameCell.textContent = column.name;
      nameCell.style.padding = '8px';
      nameCell.style.border = '1px solid black';

      const descCell = document.createElement('td');
      descCell.style.padding = '8px';
      descCell.style.border = '1px solid black';

      if (column.name === 'ID') {
        descCell.textContent = column.description || '-';
      } else {
        const input = document.createElement('input');
        input.type = 'text';
        input.value = column.description || '';
        input.style.width = '100%';
        input.style.boxSizing = 'border-box';
        input.style.padding = '4px';
        input.dataset.fieldName = column.name;
        input.dataset.originalValue = column.description || '';
        descCell.appendChild(input);
        inputElements.push(input);
      }

      const typeCell = document.createElement('td');
      typeCell.textContent = column.data_type || '-';
      typeCell.style.padding = '8px';
      typeCell.style.border = '1px solid black';

      const nullCell = document.createElement('td');
      nullCell.textContent = column.is_not_null === 'YES' || column.is_not_null === true ? 'Да' : 'Нет';
      nullCell.style.padding = '8px';
      nullCell.style.border = '1px solid black';
      nullCell.style.textAlign = 'left';

      const pkCell = document.createElement('td');
      pkCell.textContent = column.is_primary_key === 'PRI' || column.is_primary_key === true ? 'Да' : 'Нет';
      pkCell.style.padding = '8px';
      pkCell.style.border = '1px solid black';
      pkCell.style.textAlign = 'left';

      const uniqueCell = document.createElement('td');
      uniqueCell.textContent = column.is_unique === 'UNI' || column.is_unique === true ? 'Да' : 'Нет';
      uniqueCell.style.padding = '8px';
      uniqueCell.style.border = '1px solid black';
      uniqueCell.style.textAlign = 'left';

      row.appendChild(numCell);
      row.appendChild(nameCell);
      row.appendChild(descCell);
      row.appendChild(typeCell);
      row.appendChild(nullCell);
      row.appendChild(pkCell);
      row.appendChild(uniqueCell);
      tbody.appendChild(row);
    });
    table.appendChild(tbody);
    tableScrollContainer.appendChild(table);

    const tableInfo = document.createElement('div');
    tableInfo.classList.add('sql-table-info');
    tableInfo.style.marginBottom = '15px';
    tableInfo.style.padding = '10px';
    tableInfo.style.backgroundColor = '#f9f9f9';
    tableInfo.style.borderRadius = '5px';
    tableInfo.style.border = '1px solid #ddd';
    tableInfo.innerHTML = `
      <div><strong>Наименование таблицы в БД:</strong> ${tableName}</div>
      <div><strong>Русское название:</strong> ${rusName}</div>
      <div><strong>Количество полей:</strong> ${result.columns_info.length}</div>
      <div><strong>База данных:</strong> ${currentDbName}</div>
    `;

    modalData.appendChild(tableInfo);
    modalData.appendChild(tableScrollContainer);

    const buttonContainer = document.createElement('div');
    buttonContainer.style.marginTop = '20px';
    buttonContainer.style.padding = '15px';
    buttonContainer.style.borderTop = '1px solid #ddd';
    buttonContainer.style.display = 'flex';
    buttonContainer.style.justifyContent = 'flex-end';
    buttonContainer.style.gap = '10px';

    const editBtn = document.createElement('button');
    editBtn.textContent = 'Редактировать';
    editBtn.style.padding = '8px 20px';
    editBtn.style.backgroundColor = '#007bff';
    editBtn.style.color = 'white';
    editBtn.style.border = 'none';
    editBtn.style.borderRadius = '4px';
    editBtn.style.cursor = 'pointer';
    editBtn.style.fontSize = '14px';

    editBtn.addEventListener('click', async () => {
      const changedFields = inputElements.filter(input => {
        return input.value !== input.dataset.originalValue;
      });

      if (changedFields.length === 0) {
        showConfirmModal('Нет изменений', 'Вы не внесли никаких изменений.');
        return;
      }

      editBtn.disabled = true;
      editBtn.textContent = 'Сохранение...';

      try {
        const promises = changedFields.map(input => {
          const fieldName = input.dataset.fieldName;
          const newDescription = input.value;
          return changeDescriptions(tableName, currentDbName, fieldName, newDescription);
        });

        await Promise.all(promises);

        changedFields.forEach(input => {
          input.dataset.originalValue = input.value;
        });

        result.columns_info.forEach(col => {
          const changedInput = changedFields.find(inp => inp.dataset.fieldName === col.name);
          if (changedInput) {
            col.description = changedInput.value;
          }
        });

        const mainTableHeaders = document.querySelectorAll('.mainTable thead th');
        result.columns_info.forEach((col, index) => {
          if (mainTableHeaders[index]) {
            mainTableHeaders[index].textContent = col.description || col.name;
          }
        });

        showConfirmModal('Успешно', 'Изменения успешно сохранены');
      } catch (error) {
        console.error('Ошибка при сохранении изменений:', error);
        showConfirmModal('Ошибка', 'Произошла ошибка при сохранении изменений.', true);
      } finally {
        editBtn.disabled = false;
        editBtn.textContent = 'Редактировать';
      }
    });

    const printBtn = document.createElement('button');
    printBtn.textContent = 'Печать';
    printBtn.style.padding = '8px 20px';
    printBtn.style.backgroundColor = '#4CAF50';
    printBtn.style.color = 'white';
    printBtn.style.border = 'none';
    printBtn.style.borderRadius = '4px';
    printBtn.style.cursor = 'pointer';
    printBtn.style.fontSize = '14px';

    printBtn.addEventListener('click', async () => {
      await generateStructureReport(tableName, rusName, result.columns_info);
    });

    const closeButton = document.createElement('button');
    closeButton.textContent = 'Закрыть';
    closeButton.style.padding = '8px 20px';
    closeButton.style.backgroundColor = '#6c757d';
    closeButton.style.color = 'white';
    closeButton.style.border = 'none';
    closeButton.style.borderRadius = '4px';
    closeButton.style.cursor = 'pointer';
    closeButton.style.fontSize = '14px';

    closeButton.addEventListener('click', () => {
      modalSql.style.display = 'none';
    });

    buttonContainer.appendChild(editBtn);
    buttonContainer.appendChild(printBtn);
    buttonContainer.appendChild(closeButton);
    modalData.appendChild(buttonContainer);
  }

  // Функция для генерации DOCX отчета со структурой таблицы
  async function generateStructureReport(tableName, rusName, columnsInfo) {
    try {
      loader.show('Формирование DOCX отчета...');

      const elements = [];

      elements.push({
        type: 'title',
        text: `Структура таблицы "${rusName}"`,
        formatting: {
          font_name: 'Arial',
          font_size: 18,
          alignment: 'center',
          bold: true,
          space_after: 12
        }
      });

      elements.push({
        type: 'paragraph',
        text: `Дата формирования: ${new Date().toLocaleString('ru-RU')}`,
        formatting: {
          font_size: 11,
          alignment: 'right',
          italic: true,
          space_after: 12
        }
      });

      elements.push({
        type: 'paragraph',
        text: `Имя таблицы в БД: ${tableName}`,
        formatting: { font_size: 11, space_after: 4 }
      });

      elements.push({
        type: 'paragraph',
        text: `База данных: ${currentDbName}`,
        formatting: { font_size: 11, space_after: 4 }
      });

      elements.push({
        type: 'paragraph',
        text: `Количество полей: ${columnsInfo.length}`,
        formatting: { font_size: 11, space_after: 16 }
      });

      elements.push({
        type: 'title',
        text: 'Детальная структура таблицы',
        formatting: {
          font_size: 14,
          bold: true,
          space_before: 12,
          space_after: 8
        }
      });

      const structureHeaders = ['№', 'Поле (БД)', 'Тип данных', 'Null', 'Первичный ключ', 'Уникальность'];
      const structureRows = columnsInfo.map((col, index) => [
        (index + 1).toString(),
        col.name,
        col.data_type || '-',
        (col.is_not_null === 'YES' || col.is_not_null === true) ? 'Да' : 'Нет',
        (col.is_primary_key === 'PRI' || col.is_primary_key === true) ? 'Да' : 'Нет',
        (col.is_unique === 'UNI' || col.is_unique === true) ? 'Да' : 'Нет'
      ]);

      elements.push({
        type: 'table',
        headers: structureHeaders,
        rows: structureRows
      });

      elements.push({
        type: 'paragraph',
        text: `Отчет сгенерирован автоматически. Всего полей: ${columnsInfo.length}`,
        formatting: {
          font_size: 10,
          alignment: 'center',
          italic: true,
          space_before: 16
        }
      });

      const { downloadDocx } = await import('./report.js');
      const filename = `${tableName}_structure_${new Date().toISOString().slice(0,19).replace(/:/g, '-')}.docx`;
      await downloadDocx(elements, filename);

      loader.close();
      console.log(`Отчет со структурой таблицы "${rusName}" успешно сохранен!`);
    } catch (error) {
      console.error('Ошибка при формировании отчета:', error);
      loader.close();
    }
  }

  function checkVoidTable(result, tableName, totalRowsCount, rusName) {
    console.log(totalRowsCount);
    console.log(result);
    const containerContent = document.querySelector('div .container_content');

    currentColumnsInfo = result.columns_info;
    currentTableName = tableName;
    currentRusName = rusName;
    currentTableData = [];

    containerContent.innerHTML = '';

    const name = document.createElement('div');
    const tableWrapper = document.createElement('div');
    const tableScroll = document.createElement('div');
    const tableHead = document.createElement('thead');
    tableWrapper.classList.add('table-wrapper');
    tableScroll.classList.add('table-scroll');
    name.classList = 'table-name';
    name.innerHTML = `${rusName}<img class="sql-img" src="static/img/sql-svg.svg" alt="SQL">`;
    containerContent.append(name);

    const filterContainer = document.createElement('div');
    filterContainer.id = 'filter-container';
    containerContent.appendChild(filterContainer);

    createFilterComponent(
        filterContainer,
        result.columns_info,
        (field, value, exactMatch) => handleFilterApply(field, value, exactMatch, result, rusName, tableName),
        () => handleFilterReset(result, rusName, tableName)
    );

    document.querySelector('.sql-img').addEventListener('click', (e) => {
      createSqlModal(result, tableName, rusName);
    });

    const table = document.createElement('table');
    table.classList.add('mainTable');

    const thead = document.createElement('thead');
    const headerRow = document.createElement('tr');
    result.columns_info.forEach(column => {
      const th = document.createElement('th');
      th.innerHTML = `${column.description}`;
      headerRow.append(th);
    });
    thead.append(headerRow);
    table.append(thead);

    const tbody = document.createElement('tbody');
    const emptyRow = document.createElement('tr');
    const emptyCell = document.createElement('td');
    emptyCell.colSpan = result.columns_info.length;
    emptyCell.textContent = 'Таблица пуста. Нажмите "Добавить" чтобы создать запись.';
    emptyCell.classList.add('empty-table-message');
    emptyRow.appendChild(emptyCell);
    tbody.appendChild(emptyRow);
    table.appendChild(tbody);

    tableScroll.appendChild(table);
    tableWrapper.appendChild(tableScroll);
    containerContent.append(tableWrapper);

    const btns = document.querySelector('.table-buttons');
    if (btns) {
      btns.remove();
    }

    const buttons = document.createElement('div');
    buttons.classList = 'table-buttons';
    buttons.innerHTML = `<button class="insert">Добавить</button>`
    buttons.innerHTML += `<button class="edit" disabled>Редактировать</button>`;
    buttons.innerHTML += `<button class="copy" disabled>Добавить с копированием</button>`;
    buttons.innerHTML += `<button class="delete" disabled>Удалить</button>`;
    buttons.innerHTML += `<button class="report">Отчет</button>`;
    buttons.innerHTML += `<button class="maps" disabled>Показать карту</button>`;

    tableScroll.parentElement.append(buttons);

    const btnInsert = document.querySelector('.insert');
    const btnEdit = document.querySelector('.edit');
    const btnCopy = document.querySelector('.copy');
    const btnDelete = document.querySelector('.delete');
    const btnReport = document.querySelector('.report');
    const btmMap = document.querySelector('.maps');

    const modalParent = document.querySelector('.container_content');
    const modalInser = new Modal(modalParent, 'insert', result.columns_info.length, result.columns_info, null, insertRow, result, rusName, tableName, currentDbName);

    btnInsert.addEventListener('click', () => {
      console.log('Insert button clicked in void table');
      modalInser.createModal(() => {
        createTable(tableName, rusName, currentDbName);
      });
    });

    btnReport.addEventListener('click', () => {
      generateReport(tableName, rusName, result.columns_info);
    });
  }

  function createTableContent(result, columnsInfo, tableName, rusName) {
    loader.show('Загрузка....');

    const containerContent = document.querySelector('.container_content');

    currentColumnsInfo = columnsInfo;
    currentTableName = tableName;
    currentRusName = rusName;

    containerContent.innerHTML = '';

    const name = document.createElement('div');
    name.classList = 'table-name';
    name.innerHTML = `${rusName} <img class="sql-img" src="static/img/sql-svg.svg" alt="SQL">`;
    containerContent.append(name);

    const filterContainer = document.createElement('div');
    filterContainer.id = 'filter-container';
    containerContent.appendChild(filterContainer);

    getRowsTable(tableName, null, null, currentDbName).then(dataTable => {
      currentTableData = dataTable.rows;

      createFilterComponent(
          filterContainer,
          columnsInfo,
          (field, value, exactMatch) => handleFilterApply(field, value, exactMatch, result, rusName, tableName),
          () => handleFilterReset(result, rusName, tableName)
      );

      const hasData = currentTableData.length > 0;
      renderTableData(containerContent, currentTableData, columnsInfo, result, rusName, tableName, hasData);

      loader.close();
    }).catch(error => {
      console.error('Ошибка загрузки данных:', error);
      loader.close();
    });

    document.querySelector('.sql-img').addEventListener('click', (e) => {
      createSqlModal(result, tableName, rusName);
    });
  }

  function generateTable(result, rusName, tableNane) {
    if (result.total_rows_count === 0) {
      checkVoidTable(result, tableNane, result.total_rows_count, rusName);
    } else {
      createTableContent(result, result.columns_info, tableNane, rusName);
    }
  }

  // Функция для сбора данных таблицы и формирования отчета
  async function generateReport(tableName, rusName, columnsInfo) {
    try {
      let reportData = currentFilteredData || currentTableData;

      if (reportData.length === 0) {
        const dataTable = await getRowsTable(tableName, null, null, currentDbName);
        reportData = dataTable.rows;
      }

      showReportModalWrapper(tableName, rusName, columnsInfo, reportData);
    } catch (error) {
      console.error('Ошибка при сборе данных:', error);
      loader.close();
    }
  }

  // ==================== ИНИЦИАЛИЗАЦИЯ ====================

  // Загружаем структуру таблиц
  loadTableStructure();
}
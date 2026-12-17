let rawParsedData = [];
let filteredData = [];
let currentMasterViewData = [];
let currentSummaryViewData = [];
let currentBankViewData = [];
let currentBankDateKeys = [];
let currentActiveTab = 'masterTab';

// Default loaded from config.json (fallback if opened directly via file://)
let defaultHoursPerBankedDay = 6;
let hoursPerBankedDay = defaultHoursPerBankedDay;

// Global Lookup State
let currentLookup = {
    type: null, // 'id' or 'name'
    value: ''
};

// Multi-column Sorting Tracking
let activeSorts = {
    masterTable: [],
    summaryTable: [],
    bankTable: []
};

// Pagination Tracking
let pageState = {
    masterTable: { page: 1, limit: 10, totalPages: 1 },
    summaryTable: { page: 1, limit: 10, totalPages: 1 },
    bankTable: { page: 1, limit: 10, totalPages: 1 }
};

// Column Key Mappings
const masterKeys = [null, 'id', 'grade', 'lastName', 'firstName', 'date', 'timeIn', 'timeOut', 'elapsedHours'];
const summaryKeys = [null, 'id', 'grade', 'lastName', 'firstName', 'totalHours', 'totalDays'];
const bankKeys = [null, 'id', 'grade', 'lastName', 'firstName', 'daysBanked'];

// --- CONFIG LOADER --- //
async function loadConfig() {
    const input = document.getElementById('hoursPerBankedDayInput');
    try {
        const response = await fetch('config.json', { cache: 'no-store' });
        if (response.ok) {
            const config = await response.json();
            const parsed = parseFloat(config.HOURS_PER_BANKED_DAY);
            if (!isNaN(parsed) && parsed > 0) {
                defaultHoursPerBankedDay = parsed;
            }
        }
    } catch (err) {
        // Fallback to defaultHoursPerBankedDay when config.json cannot be fetched (e.g., file:// protocol)
        console.warn('Could not load config.json; using fallback HOURS_PER_BANKED_DAY:', defaultHoursPerBankedDay);
    }

    if (input && input.value.trim() === '') {
        input.value = defaultHoursPerBankedDay;
        hoursPerBankedDay = defaultHoursPerBankedDay;
    }
}

function handleHoursPerBankedDayChange() {
    const input = document.getElementById('hoursPerBankedDayInput');
    const rawVal = input.value.trim();

    if (rawVal === '') {
        hoursPerBankedDay = defaultHoursPerBankedDay;
    } else {
        const parsed = parseFloat(rawVal);
        if (!isNaN(parsed) && parsed > 0) {
            hoursPerBankedDay = parsed;
        } else {
            hoursPerBankedDay = defaultHoursPerBankedDay;
            input.value = defaultHoursPerBankedDay;
        }
    }

    if (rawParsedData.length > 0) {
        renderBank();
    }
}

function ensureDefaultHoursPerBankedDay() {
    const input = document.getElementById('hoursPerBankedDayInput');
    if (input && input.value.trim() === '') {
        input.value = defaultHoursPerBankedDay;
        hoursPerBankedDay = defaultHoursPerBankedDay;
        if (rawParsedData.length > 0) {
            renderBank();
        }
    }
}

// --- THEME COMBINATION TOGGLE (4 STATES) --- //
function updateTheme() {
    const isDark = document.getElementById('darkModeToggle').checked;
    const isHighContrast = document.getElementById('highContrastToggle').checked;

    document.body.classList.toggle('dark-mode', isDark);
    document.body.classList.toggle('high-contrast', isHighContrast);
}

function getProp(obj, keyName) {
    const lowerKey = keyName.toLowerCase();
    for (let k in obj) {
        if (k.toLowerCase() === lowerKey) return obj[k];
    }
    return '';
}

// Format Student ID as a 6-digit string allowing leading zeros
function formatStudentId(idVal) {
    if (idVal === null || idVal === undefined) return '';
    const trimmed = String(idVal).trim();
    if (!trimmed) return '';
    if (/^\d+$/.test(trimmed)) {
        return trimmed.padStart(6, '0');
    }
    return trimmed;
}

function extractDateTime(dtStr) {
    if (!dtStr) return { date: '', time: '' };
    const str = String(dtStr).trim();
    const parts = str.split(' ');
    if (parts.length >= 2) {
        return { date: parts[0], time: parts.slice(1).join(' ') };
    }
    const d = new Date(dtStr);
    if (!isNaN(d.getTime())) {
        const mo = String(d.getMonth() + 1).padStart(2, '0');
        const da = String(d.getDate()).padStart(2, '0');
        const yr = d.getFullYear();
        return {
            date: `${mo}/${da}/${yr}`,
            time: d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
        };
    }
    return { date: str, time: '' };
}

// Normalize dates to YYYY-MM-DD so equivalent dates match reliably
function normalizeDateKey(dateStr) {
    if (!dateStr) return '';
    const str = String(dateStr).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
    const d = new Date(str);
    if (!isNaN(d.getTime())) {
        const yr = d.getFullYear();
        const mo = String(d.getMonth() + 1).padStart(2, '0');
        const da = String(d.getDate()).padStart(2, '0');
        return `${yr}-${mo}-${da}`;
    }
    return str.toLowerCase();
}

function formatDateKeyForHeader(dateKey) {
    const parts = dateKey.split('-');
    if (parts.length === 3) {
        return `${parts[1]}/${parts[2]}/${parts[0]}`;
    }
    return dateKey;
}

function parseLocalDateFromKey(dateKey) {
    const [yr, mo, da] = dateKey.split('-').map(Number);
    return new Date(yr, mo - 1, da, 0, 0, 0, 0);
}

function toDateKeyFromDate(d) {
    const yr = d.getFullYear();
    const mo = String(d.getMonth() + 1).padStart(2, '0');
    const da = String(d.getDate()).padStart(2, '0');
    return `${yr}-${mo}-${da}`;
}

function generateDateRangeKeys(startKey, endKey) {
    const keys = [];
    if (!startKey || !endKey) return keys;
    const start = parseLocalDateFromKey(startKey);
    const end = parseLocalDateFromKey(endKey);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) return keys;

    const current = new Date(start);
    while (current <= end) {
        keys.push(toDateKeyFromDate(current));
        current.setDate(current.getDate() + 1);
    }
    return keys;
}

function getBankDateKeys() {
    const showAll = document.getElementById('showAllDates').checked;
    const startStr = document.getElementById('startDate').value;
    const endStr = document.getElementById('endDate').value;

    if (!showAll && startStr && endStr) {
        return generateDateRangeKeys(startStr, endStr);
    }

    // Use min and max dates logged across the current filtered data
    const validDateKeys = filteredData
        .map(row => normalizeDateKey(row.date))
        .filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k))
        .sort();

    if (validDateKeys.length === 0) return [];
    return generateDateRangeKeys(validDateKeys[0], validDateKeys[validDateKeys.length - 1]);
}

// Parse elapsed duration into whole number hours, rounded down (ignoring minutes & seconds)
function parseElapsedToWholeHours(elapsedStr) {
    if (!elapsedStr) return 0;
    if (typeof elapsedStr === 'number') {
        return Math.max(0, Math.floor(elapsedStr * 24 + 1e-9));
    }
    const parts = String(elapsedStr).trim().split(':');
    const hours = parseInt(parts[0], 10);
    return isNaN(hours) ? 0 : Math.max(0, hours);
}

// Format Days Banked cleanly (e.g., 2 instead of 2.00, 1.5 instead of 1.50, max 2 decimals)
function formatDaysBanked(val) {
    if (isNaN(val)) return '0';
    return parseFloat(val.toFixed(2)).toString();
}

// File Upload Handler
document.getElementById('fileUpload').addEventListener('change', function(e) {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function(e) {
        const data = new Uint8Array(e.target.result);
        const workbook = XLSX.read(data, {type: 'array'});
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        
        const rawSheetData = XLSX.utils.sheet_to_json(worksheet, {raw: false});
        
        // Track seen (Student ID + Date) combinations so multiple entries on the same day only count once
        const seenUserDates = new Set();
        const deduplicatedData = [];

        rawSheetData.forEach((row) => {
            let arrivedRaw = getProp(row, 'Arrived');
            let leftRaw = getProp(row, 'Left');
            let elapsedRaw = getProp(row, 'Elapsed time');
            
            if (!leftRaw || String(leftRaw).trim() === '') {
                leftRaw = arrivedRaw;
                if (!elapsedRaw || String(elapsedRaw).trim() === '') {
                    elapsedRaw = '00:00:00';
                }
            }

            const arrivedInfo = extractDateTime(arrivedRaw);
            const leftInfo = extractDateTime(leftRaw);
            const studentId = formatStudentId(getProp(row, 'ID') || getProp(row, 'Student ID'));
            const dateKey = normalizeDateKey(arrivedInfo.date);

            if (studentId && dateKey) {
                const userDateComposite = `${studentId.toLowerCase()}|${dateKey}`;
                if (seenUserDates.has(userDateComposite)) {
                    return; // Skip duplicate entry for the same user on the same date
                }
                seenUserDates.add(userDateComposite);
            }

            deduplicatedData.push({
                originalIndex: deduplicatedData.length,
                id: studentId,
                grade: getProp(row, 'Grade'),
                lastName: getProp(row, 'Last Name'),
                firstName: getProp(row, 'First Name'),
                date: arrivedInfo.date,
                dateKey: dateKey,
                timeIn: arrivedInfo.time,
                timeOut: leftInfo.time,
                elapsedHours: parseElapsedToWholeHours(elapsedRaw)
            });
        });

        rawParsedData = deduplicatedData;
        
        activeSorts.masterTable = [];
        activeSorts.summaryTable = [];
        activeSorts.bankTable = [];
        updateSortHeaders('masterTable');
        updateSortHeaders('summaryTable');
        updateSortHeaders('bankTable');

        processData();
    };
    reader.readAsArrayBuffer(file);
});

// --- GLOBAL LOOKUP LOGIC --- //

function applyLookup(type) {
    if (type === 'id') {
        currentLookup.type = 'id';
        currentLookup.value = document.getElementById('searchIdInput').value.trim().toLowerCase();
        document.getElementById('searchNameInput').value = '';
    } else if (type === 'name') {
        currentLookup.type = 'name';
        currentLookup.value = document.getElementById('searchNameInput').value.trim().toLowerCase();
        document.getElementById('searchIdInput').value = '';
    }
    
    pageState.masterTable.page = 1;
    pageState.summaryTable.page = 1;
    pageState.bankTable.page = 1;
    
    processData();
}

function clearLookup() {
    currentLookup = { type: null, value: '' };
    document.getElementById('searchIdInput').value = '';
    document.getElementById('searchNameInput').value = '';
    
    pageState.masterTable.page = 1;
    pageState.summaryTable.page = 1;
    pageState.bankTable.page = 1;
    
    processData();
}

// Apply Date range and Global Lookups
function processData() {
    if (rawParsedData.length === 0) return;

    const showAll = document.getElementById('showAllDates').checked;
    const startStr = document.getElementById('startDate').value;
    const endStr = document.getElementById('endDate').value;

    filteredData = rawParsedData.filter(row => {
        // 1. Evaluate Date Filter
        let datePass = true;
        if (!showAll && startStr && endStr) {
            if (!row.date) {
                datePass = false;
            } else {
                const [sYear, sMonth, sDay] = startStr.split('-');
                const startDate = new Date(sYear, sMonth - 1, sDay, 0, 0, 0, 0);

                const [eYear, eMonth, eDay] = endStr.split('-');
                const endDate = new Date(eYear, eMonth - 1, eDay, 23, 59, 59, 999);

                const rowDate = new Date(row.date);
                datePass = (rowDate >= startDate && rowDate <= endDate);
            }
        }
        
        if (!datePass) return false;

        // 2. Evaluate Global Lookup Filter
        if (currentLookup.type === 'id' && currentLookup.value !== '') {
            const formattedQuery = formatStudentId(currentLookup.value).toLowerCase();
            if (String(row.id).toLowerCase() !== currentLookup.value && String(row.id).toLowerCase() !== formattedQuery) {
                return false;
            }
        } else if (currentLookup.type === 'name' && currentLookup.value !== '') {
            const query = currentLookup.value;
            const fName = String(row.firstName).toLowerCase();
            const lName = String(row.lastName).toLowerCase();
            
            if (!fName.includes(query) && !lName.includes(query)) return false;
        }

        return true;
    });

    renderMaster();
    renderSummary();
    renderBank();
}

// --- RENDER LOGIC WITH ARRAY SORTING & PAGINATION --- //

function renderMaster() {
    const tbody = document.getElementById('masterBody');
    const statsBox = document.getElementById('masterStats');
    const paginationBox = document.getElementById('masterPagination');
    tbody.innerHTML = '';

    if (filteredData.length === 0) {
        currentMasterViewData = [];
        tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;">No data matching criteria.</td></tr>';
        statsBox.style.display = 'none';
        paginationBox.style.display = 'none';
        return;
    }

    let displayData = [...filteredData];

    if (currentLookup.value !== '') {
        let totalHours = 0;
        let uniqueDates = new Set();
        displayData.forEach(row => {
            totalHours += row.elapsedHours;
            if (row.date) uniqueDates.add(normalizeDateKey(row.date));
        });
        document.getElementById('masterTotalTime').innerText = totalHours;
        document.getElementById('masterTotalDays').innerText = uniqueDates.size;
        statsBox.style.display = 'block';
    } else {
        statsBox.style.display = 'none';
    }

    displayData = applyArraySort(displayData, 'masterTable', masterKeys);
    currentMasterViewData = displayData;

    paginationBox.style.display = 'flex';
    let limitVal = pageState.masterTable.limit;
    let itemsPerPage = limitVal === 'all' ? displayData.length : parseInt(limitVal);
    
    let totalPages = Math.ceil(displayData.length / itemsPerPage) || 1;
    pageState.masterTable.totalPages = totalPages;

    if (pageState.masterTable.page > totalPages) pageState.masterTable.page = totalPages;
    if (pageState.masterTable.page < 1) pageState.masterTable.page = 1;
    
    let startIdx = (pageState.masterTable.page - 1) * itemsPerPage;
    let paginatedData = displayData.slice(startIdx, startIdx + itemsPerPage);

    paginatedData.forEach((row, index) => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td class="row-num-col">${index + 1}</td>
            <td>${row.id}</td>
            <td>${row.grade}</td>
            <td>${row.lastName}</td>
            <td>${row.firstName}</td>
            <td>${row.date}</td>
            <td>${row.timeIn}</td>
            <td>${row.timeOut}</td>
            <td>${row.elapsedHours}</td>
        `;
        tbody.appendChild(tr);
    });

    updatePaginationUI('masterTable');
}

function renderSummary() {
    const tbody = document.getElementById('summaryBody');
    const paginationBox = document.getElementById('summaryPagination');
    tbody.innerHTML = '';

    if (filteredData.length === 0) {
        currentSummaryViewData = [];
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;">No data matching criteria.</td></tr>';
        paginationBox.style.display = 'none';
        return;
    }

    const aggregated = {};
    filteredData.forEach(row => {
        const id = row.id;
        if (!id) return;
        if (!aggregated[id]) {
            aggregated[id] = {
                id: id,
                grade: row.grade,
                lastName: row.lastName,
                firstName: row.firstName,
                totalHours: 0,
                uniqueDates: new Set()
            };
        }
        aggregated[id].totalHours += row.elapsedHours;
        if (row.date) aggregated[id].uniqueDates.add(normalizeDateKey(row.date));
    });

    let displayData = Object.values(aggregated).map((user, idx) => ({
        originalIndex: idx,
        ...user,
        totalDays: user.uniqueDates.size
    }));

    displayData = applyArraySort(displayData, 'summaryTable', summaryKeys);
    currentSummaryViewData = displayData;

    paginationBox.style.display = 'flex';
    let limitVal = pageState.summaryTable.limit;
    let itemsPerPage = limitVal === 'all' ? displayData.length : parseInt(limitVal);
    
    let totalPages = Math.ceil(displayData.length / itemsPerPage) || 1;
    pageState.summaryTable.totalPages = totalPages;

    if (pageState.summaryTable.page > totalPages) pageState.summaryTable.page = totalPages;
    if (pageState.summaryTable.page < 1) pageState.summaryTable.page = 1;
    
    let startIdx = (pageState.summaryTable.page - 1) * itemsPerPage;
    let paginatedData = displayData.slice(startIdx, startIdx + itemsPerPage);

    paginatedData.forEach((user, index) => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td class="row-num-col">${index + 1}</td>
            <td>${user.id}</td>
            <td>${user.grade}</td>
            <td>${user.lastName}</td>
            <td>${user.firstName}</td>
            <td>${user.totalHours}</td>
            <td>${user.totalDays}</td>
        `;
        tbody.appendChild(tr);
    });

    updatePaginationUI('summaryTable');
}

function renderBank() {
    const thead = document.getElementById('bankHead');
    const tbody = document.getElementById('bankBody');
    const paginationBox = document.getElementById('bankPagination');

    const dateKeys = getBankDateKeys();
    currentBankDateKeys = dateKeys;

    // Build dynamic header row: fixed columns + one column per date in range
    const headerRow = document.createElement('tr');
    headerRow.innerHTML = `
        <th class="row-num-col">#</th>
        <th class="sortable-header" onclick="sortTable('bankTable', 1)">Student ID <span class="sort-icon"></span></th>
        <th class="sortable-header" onclick="sortTable('bankTable', 2)">Grade <span class="sort-icon"></span></th>
        <th class="sortable-header" onclick="sortTable('bankTable', 3)">Last Name <span class="sort-icon"></span></th>
        <th class="sortable-header" onclick="sortTable('bankTable', 4)">First Name <span class="sort-icon"></span></th>
        <th class="sortable-header" onclick="sortTable('bankTable', 5)">Days Banked <span class="sort-icon"></span></th>
    `;

    dateKeys.forEach(dk => {
        const th = document.createElement('th');
        th.className = 'bank-date-col';
        th.innerText = formatDateKeyForHeader(dk);
        headerRow.appendChild(th);
    });

    thead.innerHTML = '';
    thead.appendChild(headerRow);
    updateSortHeaders('bankTable');

    tbody.innerHTML = '';

    if (filteredData.length === 0) {
        currentBankViewData = [];
        const totalCols = 6 + dateKeys.length;
        tbody.innerHTML = `<tr><td colspan="${totalCols}" style="text-align:center;">No data matching criteria.</td></tr>`;
        paginationBox.style.display = 'none';
        return;
    }

    const rate = hoursPerBankedDay > 0 ? hoursPerBankedDay : defaultHoursPerBankedDay;

    // Aggregate per user with daily whole-hour map
    const aggregated = {};
    filteredData.forEach(row => {
        const id = row.id;
        if (!id) return;
        if (!aggregated[id]) {
            aggregated[id] = {
                id: id,
                grade: row.grade,
                lastName: row.lastName,
                firstName: row.firstName,
                totalHours: 0,
                dailyHours: {}
            };
        }
        const dk = row.dateKey || normalizeDateKey(row.date);
        aggregated[id].totalHours += row.elapsedHours;
        if (dk) {
            aggregated[id].dailyHours[dk] = row.elapsedHours;
        }
    });

    let displayData = Object.values(aggregated).map((user, idx) => ({
        originalIndex: idx,
        ...user,
        daysBanked: Math.floor(user.totalHours / rate)
    }));

    displayData = applyArraySort(displayData, 'bankTable', bankKeys);
    currentBankViewData = displayData;

    paginationBox.style.display = 'flex';
    let limitVal = pageState.bankTable.limit;
    let itemsPerPage = limitVal === 'all' ? displayData.length : parseInt(limitVal);
    
    let totalPages = Math.ceil(displayData.length / itemsPerPage) || 1;
    pageState.bankTable.totalPages = totalPages;

    if (pageState.bankTable.page > totalPages) pageState.bankTable.page = totalPages;
    if (pageState.bankTable.page < 1) pageState.bankTable.page = 1;
    
    let startIdx = (pageState.bankTable.page - 1) * itemsPerPage;
    let paginatedData = displayData.slice(startIdx, startIdx + itemsPerPage);

    paginatedData.forEach((user, index) => {
        const tr = document.createElement('tr');
        let cellsHtml = `
            <td class="row-num-col">${index + 1}</td>
            <td>${user.id}</td>
            <td>${user.grade}</td>
            <td>${user.lastName}</td>
            <td>${user.firstName}</td>
            <td>${formatDaysBanked(user.daysBanked)}</td>
        `;

        dateKeys.forEach(dk => {
            const val = Object.prototype.hasOwnProperty.call(user.dailyHours, dk)
                ? user.dailyHours[dk]
                : '';
            cellsHtml += `<td class="bank-date-col">${val}</td>`;
        });

        tr.innerHTML = cellsHtml;
        tbody.appendChild(tr);
    });

    updatePaginationUI('bankTable');
}

function switchTab(evt, tabId) {
    currentActiveTab = tabId;
    const tabContents = document.getElementsByClassName("tab-content");
    for (let i = 0; i < tabContents.length; i++) {
        tabContents[i].classList.remove("active");
    }
    const tabBtns = document.getElementsByClassName("tab-btn");
    for (let i = 0; i < tabBtns.length; i++) {
        tabBtns[i].classList.remove("active");
    }
    document.getElementById(tabId).classList.add("active");
    evt.currentTarget.classList.add("active");
}

// --- CSV EXPORT FUNCTIONALITY --- //

function escapeCSVField(val) {
    if (val === null || val === undefined) return '';
    const str = String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}

function exportCurrentViewCSV() {
    let headers = [];
    let rows = [];
    let filePrefix = 'export';

    if (currentActiveTab === 'masterTab') {
        if (!currentMasterViewData.length) {
            alert('No data available in the current view to export.');
            return;
        }
        filePrefix = 'master_export';
        headers = ['Student ID', 'Grade', 'Last Name', 'First Name', 'Date', 'Time In', 'Time Out', 'Elapsed Time (Hours)'];
        rows = currentMasterViewData.map(row => [
            row.id,
            row.grade,
            row.lastName,
            row.firstName,
            row.date,
            row.timeIn,
            row.timeOut,
            row.elapsedHours
        ]);
    } else if (currentActiveTab === 'summaryTab') {
        if (!currentSummaryViewData.length) {
            alert('No data available in the current view to export.');
            return;
        }
        filePrefix = 'summary_export';
        headers = ['Student ID', 'Grade', 'Last Name', 'First Name', 'Total Time (Hours)', 'Total Days'];
        rows = currentSummaryViewData.map(user => [
            user.id,
            user.grade,
            user.lastName,
            user.firstName,
            user.totalHours,
            user.totalDays
        ]);
    } else if (currentActiveTab === 'bankTab') {
        if (!currentBankViewData.length) {
            alert('No data available in the current view to export.');
            return;
        }
        filePrefix = 'bank_export';
        headers = [
            'Student ID',
            'Grade',
            'Last Name',
            'First Name',
            'Days Banked',
            ...currentBankDateKeys.map(formatDateKeyForHeader)
        ];
        rows = currentBankViewData.map(user => [
            user.id,
            user.grade,
            user.lastName,
            user.firstName,
            formatDaysBanked(user.daysBanked),
            ...currentBankDateKeys.map(dk =>
                Object.prototype.hasOwnProperty.call(user.dailyHours, dk) ? user.dailyHours[dk] : ''
            )
        ]);
    }

    const csvContent = [
        headers.map(escapeCSVField).join(','),
        ...rows.map(r => r.map(escapeCSVField).join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.setAttribute('href', url);
    link.setAttribute('download', `${filePrefix}_${dateStamp}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

// --- PAGINATION ACTIONS --- //

function changeLimit(tableId, newLimit) {
    pageState[tableId].limit = newLimit;
    pageState[tableId].page = 1;
    
    if (tableId === 'masterTable') renderMaster();
    else if (tableId === 'summaryTable') renderSummary();
    else if (tableId === 'bankTable') renderBank();
}

function changePage(tableId, action) {
    const state = pageState[tableId];
    
    if (action === 'first') state.page = 1;
    else if (action === 'prev') state.page = Math.max(1, state.page - 1);
    else if (action === 'next') state.page = Math.min(state.totalPages, state.page + 1);
    else if (action === 'last') state.page = state.totalPages;

    if (tableId === 'masterTable') renderMaster();
    else if (tableId === 'summaryTable') renderSummary();
    else if (tableId === 'bankTable') renderBank();
}

function updatePaginationUI(tableId) {
    const state = pageState[tableId];
    let prefix = 'm';
    let infoId = 'masterPageInfo';
    if (tableId === 'summaryTable') {
        prefix = 's';
        infoId = 'summaryPageInfo';
    } else if (tableId === 'bankTable') {
        prefix = 'b';
        infoId = 'bankPageInfo';
    }
    
    document.getElementById(infoId).innerText = `Page ${state.page} of ${state.totalPages}`;

    document.getElementById(`${prefix}BtnFirst`).disabled = (state.page === 1);
    document.getElementById(`${prefix}BtnPrev`).disabled = (state.page === 1);
    document.getElementById(`${prefix}BtnNext`).disabled = (state.page === state.totalPages);
    document.getElementById(`${prefix}BtnLast`).disabled = (state.page === state.totalPages);
}

// --- SORTING LOGIC --- //

function clearAllSorts() {
    activeSorts.masterTable = [];
    activeSorts.summaryTable = [];
    activeSorts.bankTable = [];
    
    updateSortHeaders('masterTable');
    updateSortHeaders('summaryTable');
    updateSortHeaders('bankTable');
    
    pageState.masterTable.page = 1;
    pageState.summaryTable.page = 1;
    pageState.bankTable.page = 1;
    
    if (rawParsedData.length > 0) {
        renderMaster();
        renderSummary();
        renderBank();
    }
}

function parseValueForSort(val) {
    if (val === null || val === undefined || val === '') return '';
    
    if (typeof val === 'number') return val;
    
    if (!isNaN(val) && !isNaN(parseFloat(val)) && !String(val).includes('/')) {
        return parseFloat(val);
    }
    if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(val)) {
        return new Date(val).getTime();
    }
    if (/(AM|PM)$/i.test(val)) {
        let dummyDate = new Date("01/01/2000 " + val);
        if (!isNaN(dummyDate.getTime())) return dummyDate.getTime();
    }
    
    return val.toString().toLowerCase();
}

function sortTable(tableId, colIndex) {
    const tableSorts = activeSorts[tableId];
    const existingSortIndex = tableSorts.findIndex(s => s.colIndex === colIndex);

    if (existingSortIndex > -1) {
        if (tableSorts[existingSortIndex].dir === 'asc') {
            tableSorts[existingSortIndex].dir = 'desc';
        } else {
            tableSorts.splice(existingSortIndex, 1);
        }
    } else {
        tableSorts.push({ colIndex: colIndex, dir: 'asc' });
    }

    pageState[tableId].page = 1;
    updateSortHeaders(tableId);

    if (tableId === 'masterTable') renderMaster();
    else if (tableId === 'summaryTable') renderSummary();
    else if (tableId === 'bankTable') renderBank();
}

function updateSortHeaders(tableId) {
    const table = document.getElementById(tableId);
    if (!table) return;
    const ths = table.querySelectorAll('thead th');
    
    ths.forEach(th => {
        const iconSpan = th.querySelector('.sort-icon');
        if (iconSpan) iconSpan.innerHTML = '';
    });

    const tableSorts = activeSorts[tableId];
    tableSorts.forEach((sort, priorityIndex) => {
        const th = ths[sort.colIndex];
        if (!th) return;
        
        const iconSpan = th.querySelector('.sort-icon');
        if (iconSpan) {
            const arrow = sort.dir === 'asc' ? '▲' : '▼';
            const badge = tableSorts.length > 1 ? `<span class="sort-badge">${priorityIndex + 1}</span>` : '';
            iconSpan.innerHTML = `${arrow}${badge}`;
        }
    });
}

function applyArraySort(dataArray, tableId, keyMappings) {
    const tableSorts = activeSorts[tableId];
    if (tableSorts.length === 0) return dataArray;

    return dataArray.sort((a, b) => {
        for (let i = 0; i < tableSorts.length; i++) {
            const col = tableSorts[i].colIndex;
            const dir = tableSorts[i].dir;
            
            const objKey = keyMappings[col];
            const valA = parseValueForSort(a[objKey]);
            const valB = parseValueForSort(b[objKey]);

            if (valA < valB) return dir === 'asc' ? -1 : 1;
            if (valA > valB) return dir === 'asc' ? 1 : -1;
        }
        return a.originalIndex - b.originalIndex;
    });
}

// Initialize default HOURS_PER_BANKED_DAY from config.json on load
document.addEventListener('DOMContentLoaded', loadConfig);

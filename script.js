let rawParsedData = [];
let filteredData = [];
let currentMasterViewData = [];
let currentSummaryViewData = [];
let currentActiveTab = 'masterTab';

// Global Lookup State
let currentLookup = {
    type: null, // 'id' or 'name'
    value: ''
};

// Multi-column Sorting Tracking
let activeSorts = {
    masterTable: [], 
    summaryTable: []
};

// Pagination Tracking
let pageState = {
    masterTable: { page: 1, limit: 10, totalPages: 1 },
    summaryTable: { page: 1, limit: 10, totalPages: 1 }
};

// Column Key Mappings
const masterKeys = [null, 'id', 'grade', 'lastName', 'firstName', 'date', 'timeIn', 'timeOut', 'elapsedTime'];
const summaryKeys = [null, 'id', 'grade', 'lastName', 'firstName', 'totalMinutes', 'totalDays'];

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

// Normalize dates to YYYY-MM-DD so equivalent dates (e.g., 2/5/2026 vs 02/05/2026) match reliably
function normalizeDateKey(dateStr) {
    if (!dateStr) return '';
    const str = String(dateStr).trim();
    const d = new Date(str);
    if (!isNaN(d.getTime())) {
        const yr = d.getFullYear();
        const mo = String(d.getMonth() + 1).padStart(2, '0');
        const da = String(d.getDate()).padStart(2, '0');
        return `${yr}-${mo}-${da}`;
    }
    return str.toLowerCase();
}

function parseElapsedToMinutes(elapsedStr) {
    if (!elapsedStr) return 0;
    if (typeof elapsedStr === 'number') {
        return elapsedStr * 24 * 60;
    }
    const parts = String(elapsedStr).trim().split(':');
    let hours = 0, mins = 0, secs = 0;
    if (parts.length >= 1) hours = parseInt(parts[0], 10) || 0;
    if (parts.length >= 2) mins = parseInt(parts[1], 10) || 0;
    if (parts.length >= 3) secs = parseInt(parts[2], 10) || 0;
    return hours * 60 + mins + (secs / 60);
}

function minutesToHHMM(totalMins) {
    const h = Math.floor(totalMins / 60);
    const m = Math.floor(totalMins % 60);
    return `${h}:${m.toString().padStart(2, '0')}`;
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
            const studentId = String(getProp(row, 'ID') || getProp(row, 'Student ID')).trim();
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
                timeIn: arrivedInfo.time,
                timeOut: leftInfo.time,
                elapsedTime: elapsedRaw
            });
        });

        rawParsedData = deduplicatedData;
        
        activeSorts.masterTable = [];
        activeSorts.summaryTable = [];
        updateSortHeaders('masterTable');
        updateSortHeaders('summaryTable');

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
    
    processData();
}

function clearLookup() {
    currentLookup = { type: null, value: '' };
    document.getElementById('searchIdInput').value = '';
    document.getElementById('searchNameInput').value = '';
    
    pageState.masterTable.page = 1;
    pageState.summaryTable.page = 1;
    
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
            if (String(row.id).toLowerCase() !== currentLookup.value) return false;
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

    // Evaluate Filtered Stats if a Lookup is active
    if (currentLookup.value !== '') {
        let totalMinutes = 0;
        let uniqueDates = new Set();
        displayData.forEach(row => {
            totalMinutes += parseElapsedToMinutes(row.elapsedTime);
            if (row.date) uniqueDates.add(normalizeDateKey(row.date));
        });
        document.getElementById('masterTotalTime').innerText = minutesToHHMM(totalMinutes);
        document.getElementById('masterTotalDays').innerText = uniqueDates.size;
        statsBox.style.display = 'block';
    } else {
        statsBox.style.display = 'none';
    }

    // Apply Sort & Save Full View Data
    displayData = applyArraySort(displayData, 'masterTable', masterKeys);
    currentMasterViewData = displayData;

    // Pagination Math
    paginationBox.style.display = 'flex';
    let limitVal = pageState.masterTable.limit;
    let itemsPerPage = limitVal === 'all' ? displayData.length : parseInt(limitVal);
    
    let totalPages = Math.ceil(displayData.length / itemsPerPage) || 1;
    pageState.masterTable.totalPages = totalPages;

    if (pageState.masterTable.page > totalPages) pageState.masterTable.page = totalPages;
    if (pageState.masterTable.page < 1) pageState.masterTable.page = 1;
    
    let startIdx = (pageState.masterTable.page - 1) * itemsPerPage;
    let paginatedData = displayData.slice(startIdx, startIdx + itemsPerPage);

    // Build DOM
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
            <td>${row.elapsedTime}</td>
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

    // Aggregate (already deduplicated to 1 entry per user per date)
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
                totalMinutes: 0,
                uniqueDates: new Set()
            };
        }
        aggregated[id].totalMinutes += parseElapsedToMinutes(row.elapsedTime);
        if (row.date) aggregated[id].uniqueDates.add(normalizeDateKey(row.date));
    });

    let displayData = Object.values(aggregated).map((user, idx) => ({
        originalIndex: idx, 
        ...user,
        totalDays: user.uniqueDates.size
    }));

    // Apply Sort & Save Full View Data
    displayData = applyArraySort(displayData, 'summaryTable', summaryKeys);
    currentSummaryViewData = displayData;

    // Pagination Math
    paginationBox.style.display = 'flex';
    let limitVal = pageState.summaryTable.limit;
    let itemsPerPage = limitVal === 'all' ? displayData.length : parseInt(limitVal);
    
    let totalPages = Math.ceil(displayData.length / itemsPerPage) || 1;
    pageState.summaryTable.totalPages = totalPages;

    if (pageState.summaryTable.page > totalPages) pageState.summaryTable.page = totalPages;
    if (pageState.summaryTable.page < 1) pageState.summaryTable.page = 1;
    
    let startIdx = (pageState.summaryTable.page - 1) * itemsPerPage;
    let paginatedData = displayData.slice(startIdx, startIdx + itemsPerPage);

    // Build DOM
    paginatedData.forEach((user, index) => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td class="row-num-col">${index + 1}</td>
            <td>${user.id}</td>
            <td>${user.grade}</td>
            <td>${user.lastName}</td>
            <td>${user.firstName}</td>
            <td>${minutesToHHMM(user.totalMinutes)}</td>
            <td>${user.totalDays}</td>
        `;
        tbody.appendChild(tr);
    });

    updatePaginationUI('summaryTable');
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
    const isMaster = currentActiveTab === 'masterTab';
    const dataToExport = isMaster ? currentMasterViewData : currentSummaryViewData;

    if (!dataToExport || dataToExport.length === 0) {
        alert('No data available in the current view to export.');
        return;
    }

    let headers = [];
    let rows = [];

    if (isMaster) {
        headers = ['Student ID', 'Grade', 'Last Name', 'First Name', 'Date', 'Time In', 'Time Out', 'Elapsed Time'];
        rows = dataToExport.map(row => [
            row.id,
            row.grade,
            row.lastName,
            row.firstName,
            row.date,
            row.timeIn,
            row.timeOut,
            row.elapsedTime
        ]);
    } else {
        headers = ['Student ID', 'Grade', 'Last Name', 'First Name', 'Total Time (HH:MM)', 'Total Days'];
        rows = dataToExport.map(user => [
            user.id,
            user.grade,
            user.lastName,
            user.firstName,
            minutesToHHMM(user.totalMinutes),
            user.totalDays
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
    const filename = isMaster ? `master_export_${dateStamp}.csv` : `summary_export_${dateStamp}.csv`;
    
    link.setAttribute('href', url);
    link.setAttribute('download', filename);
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
}

function changePage(tableId, action) {
    const state = pageState[tableId];
    
    if (action === 'first') state.page = 1;
    else if (action === 'prev') state.page = Math.max(1, state.page - 1);
    else if (action === 'next') state.page = Math.min(state.totalPages, state.page + 1);
    else if (action === 'last') state.page = state.totalPages;

    if (tableId === 'masterTable') renderMaster();
    else if (tableId === 'summaryTable') renderSummary();
}

function updatePaginationUI(tableId) {
    const state = pageState[tableId];
    const prefix = tableId === 'masterTable' ? 'm' : 's';
    const infoId = tableId === 'masterTable' ? 'masterPageInfo' : 'summaryPageInfo';
    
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
    
    updateSortHeaders('masterTable');
    updateSortHeaders('summaryTable');
    
    pageState.masterTable.page = 1;
    pageState.summaryTable.page = 1;
    
    if (rawParsedData.length > 0) {
        renderMaster();
        renderSummary();
    }
}

function parseValueForSort(val) {
    if (val === null || val === undefined || val === '') return '';
    
    if (typeof val === 'number') return val;
    
    if (!isNaN(val) && !isNaN(parseFloat(val)) && !val.includes('/')) {
        return parseFloat(val);
    }
    if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(val)) {
        return new Date(val).getTime();
    }
    if (/^\d+:\d+(:\d+)?$/.test(val)) {
        return parseElapsedToMinutes(val);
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
}

function updateSortHeaders(tableId) {
    const table = document.getElementById(tableId);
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

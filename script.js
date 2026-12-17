// Session-based file registry: { id, fileName, included, rows, invalidCount }
let uploadedFiles = [];
let nextFileId = 1;

// Processed datasets derived from included files
let masterEntries = [];
let dailyTotalsList = [];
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
const masterKeys = [null, 'id', 'grade', 'lastName', 'firstName', 'date', 'timeIn', 'timeOut', 'elapsedMinutes'];
const summaryKeys = [null, 'id', 'grade', 'lastName', 'firstName', 'totalHours', 'totalDays'];
const bankKeys = [null, 'id', 'grade', 'lastName', 'firstName', 'daysBanked'];

// --- ENSURE UPLOAD UI ELEMENTS EXIST (RESILIENT FALLBACK) --- //
function ensureUploadUI() {
    const fileInput = document.getElementById('fileUpload');
    if (fileInput) {
        fileInput.multiple = true;
    }

    if (!document.getElementById('uploadStatus')) {
        const uploadSection = document.querySelector('.upload-section');
        if (uploadSection) {
            const statusDiv = document.createElement('div');
            statusDiv.id = 'uploadStatus';
            statusDiv.className = 'upload-status';
            statusDiv.style.display = 'none';
            uploadSection.appendChild(statusDiv);
        }
    }

    if (!document.getElementById('uploadedFilesList')) {
        const headerControls = document.querySelector('.header-controls');
        if (headerControls) {
            const section = document.createElement('div');
            section.id = 'uploadedFilesSection';
            section.className = 'uploaded-files-section';
            section.style.display = 'none';
            section.innerHTML = `
                <div class="section-divider"></div>
                <div class="uploaded-files-header"><strong>Included Files:</strong></div>
                <div id="uploadedFilesList" class="uploaded-files-list"></div>
            `;
            headerControls.appendChild(section);
        }
    }
}

// --- CONFIG LOADER --- //
async function loadConfig() {
    ensureUploadUI();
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

    if (uploadedFiles.length > 0) {
        renderBank();
    }
}

function ensureDefaultHoursPerBankedDay() {
    const input = document.getElementById('hoursPerBankedDayInput');
    if (input && input.value.trim() === '') {
        input.value = defaultHoursPerBankedDay;
        hoursPerBankedDay = defaultHoursPerBankedDay;
        if (uploadedFiles.length > 0) {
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

// --- HELPERS --- //
function getProp(obj, keyName) {
    const target = keyName.trim().toLowerCase();
    for (let k in obj) {
        const cleaned = k.replace(/^\uFEFF/, '').trim().toLowerCase();
        if (cleaned === target) return obj[k];
    }
    return '';
}

function formatStudentId(idVal) {
    if (idVal === null || idVal === undefined) return '';
    const trimmed = String(idVal).trim();
    if (!trimmed) return '';
    if (/^\d+$/.test(trimmed)) {
        return trimmed.padStart(6, '0');
    }
    return trimmed;
}

function parseDateTime(dtStr) {
    if (!dtStr) return null;
    const str = String(dtStr).trim();
    if (!str) return null;

    const d = new Date(str);
    if (isNaN(d.getTime())) return null;

    const yr = d.getFullYear();
    const mo = String(d.getMonth() + 1).padStart(2, '0');
    const da = String(d.getDate()).padStart(2, '0');

    return {
        ms: d.getTime(),
        dateKey: `${yr}-${mo}-${da}`,
        dateStr: `${mo}/${da}/${yr}`,
        timeStr: formatTimeFromMs(d.getTime())
    };
}

function formatTimeFromMs(ms) {
    const d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
}

function minutesToHHMM(totalMins) {
    const safeMins = Math.max(0, Math.floor(totalMins));
    const h = Math.floor(safeMins / 60);
    const m = safeMins % 60;
    return `${h}:${String(m).padStart(2, '0')}`;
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

    const validDateKeys = masterEntries
        .map(row => row.dateKey)
        .filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k))
        .sort();

    if (validDateKeys.length === 0) return [];
    return generateDateRangeKeys(validDateKeys[0], validDateKeys[validDateKeys.length - 1]);
}

function formatDaysBanked(val) {
    if (isNaN(val)) return '0';
    return Math.floor(val).toString();
}

function showUploadStatus(message) {
    ensureUploadUI();
    const statusEl = document.getElementById('uploadStatus');
    if (!statusEl) return;
    if (!message) {
        statusEl.style.display = 'none';
        statusEl.textContent = '';
        return;
    }
    statusEl.textContent = message;
    statusEl.style.display = 'block';
}

// --- MULTI-FILE UPLOAD & SESSION REGISTRY --- //
function readSpreadsheetFile(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = function(evt) {
            try {
                const data = new Uint8Array(evt.target.result);
                const workbook = XLSX.read(data, { type: 'array' });
                const firstSheetName = workbook.SheetNames[0];
                const worksheet = workbook.Sheets[firstSheetName];
                const rawSheetData = XLSX.utils.sheet_to_json(worksheet, { raw: false });

                const parsedRows = [];
                let invalidCount = 0;

                rawSheetData.forEach(row => {
                    const studentId = formatStudentId(getProp(row, 'ID') || getProp(row, 'Student ID'));
                    const arrivedRaw = getProp(row, 'Arrived');
                    const leftRaw = getProp(row, 'Left');

                    const arrivedParsed = parseDateTime(arrivedRaw);
                    if (!studentId || !arrivedParsed) {
                        invalidCount++;
                        return;
                    }

                    const isBlankLeft = !leftRaw || String(leftRaw).trim() === '';
                    let endMs = arrivedParsed.ms;

                    if (!isBlankLeft) {
                        const leftParsed = parseDateTime(leftRaw);
                        if (!leftParsed || leftParsed.ms < arrivedParsed.ms) {
                            invalidCount++;
                            return;
                        }
                        endMs = leftParsed.ms;
                    }

                    parsedRows.push({
                        id: studentId,
                        grade: String(getProp(row, 'Grade')).trim(),
                        lastName: String(getProp(row, 'Last Name')).trim(),
                        firstName: String(getProp(row, 'First Name')).trim(),
                        dateKey: arrivedParsed.dateKey,
                        date: arrivedParsed.dateStr,
                        startMs: arrivedParsed.ms,
                        endMs: endMs,
                        isBlankLeft: isBlankLeft,
                        sourceFile: file.name
                    });
                });

                resolve({ rows: parsedRows, invalidCount: invalidCount });
            } catch (err) {
                reject(err);
            }
        };
        reader.onerror = () => reject(new Error('Failed to read file.'));
        reader.readAsArrayBuffer(file);
    });
}

function findIdNameConflicts(existingFiles, newRows) {
    const existingNameById = new Map();
    existingFiles.forEach(f => {
        f.rows.forEach(r => {
            const key = r.id.toLowerCase();
            if (!existingNameById.has(key)) {
                existingNameById.set(key, `${r.firstName} ${r.lastName}`.trim().toLowerCase());
            }
        });
    });

    const conflictingIds = new Set();
    newRows.forEach(r => {
        const key = r.id.toLowerCase();
        const newName = `${r.firstName} ${r.lastName}`.trim().toLowerCase();
        if (existingNameById.has(key) && existingNameById.get(key) !== newName) {
            conflictingIds.add(r.id);
        }
    });
    return conflictingIds;
}

document.getElementById('fileUpload').addEventListener('change', async function(e) {
    ensureUploadUI();
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const statusParts = [];

    for (const file of files) {
        const duplicate = uploadedFiles.some(
            f => f.fileName.toLowerCase() === file.name.toLowerCase()
        );
        if (duplicate) {
            statusParts.push(`Skipped duplicate file "${file.name}".`);
            continue;
        }

        try {
            const result = await readSpreadsheetFile(file);
            const conflicts = findIdNameConflicts(uploadedFiles, result.rows);

            uploadedFiles.push({
                id: nextFileId++,
                fileName: file.name,
                included: true,
                rows: result.rows,
                invalidCount: result.invalidCount
            });

            let msg = result.invalidCount > 0
                ? `Added "${file.name}" (${result.rows.length} valid, ${result.invalidCount} invalid skipped).`
                : `Added "${file.name}" (${result.rows.length} valid rows).`;

            if (conflicts.size > 0) {
                msg += ` Warning: ${conflicts.size} Student ID(s) matched an existing ID with a different name and were grouped by Student ID.`;
            }
            statusParts.push(msg);
        } catch (err) {
            statusParts.push(`Could not parse "${file.name}".`);
        }
    }

    // Clear input so removed files can be re-uploaded immediately under the same name
    e.target.value = '';

    showUploadStatus(statusParts.join(' '));
    renderUploadedFilesList();

    pageState.masterTable.page = 1;
    pageState.summaryTable.page = 1;
    pageState.bankTable.page = 1;
    processData();
});

function renderUploadedFilesList() {
    ensureUploadUI();
    const section = document.getElementById('uploadedFilesSection');
    const container = document.getElementById('uploadedFilesList');
    if (!container) return;

    if (uploadedFiles.length === 0) {
        if (section) section.style.display = 'none';
        container.innerHTML = '';
        return;
    }

    if (section) section.style.display = 'flex';
    container.innerHTML = '';

    uploadedFiles.forEach(fileObj => {
        const item = document.createElement('div');
        item.className = 'uploaded-file-item';

        const label = document.createElement('label');
        label.className = 'uploaded-file-label';

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = fileObj.included;
        checkbox.addEventListener('change', () => toggleFileIncluded(fileObj.id, checkbox.checked));

        const nameSpan = document.createElement('span');
        nameSpan.innerHTML = `<strong>${escapeHtml(fileObj.fileName)}</strong>`;

        const metaSpan = document.createElement('span');
        metaSpan.className = 'file-meta';
        metaSpan.textContent = fileObj.invalidCount > 0
            ? `(${fileObj.rows.length} valid, ${fileObj.invalidCount} skipped)`
            : `(${fileObj.rows.length} valid)`;

        label.appendChild(checkbox);
        label.appendChild(nameSpan);
        label.appendChild(metaSpan);

        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'btn-remove-file';
        removeBtn.textContent = 'Remove';
        removeBtn.addEventListener('click', () => removeUploadedFile(fileObj.id));

        item.appendChild(label);
        item.appendChild(removeBtn);
        container.appendChild(item);
    });
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function toggleFileIncluded(fileId, isIncluded) {
    const fileObj = uploadedFiles.find(f => f.id === fileId);
    if (!fileObj) return;
    fileObj.included = isIncluded;

    pageState.masterTable.page = 1;
    pageState.summaryTable.page = 1;
    pageState.bankTable.page = 1;
    processData();
}

function removeUploadedFile(fileId) {
    const idx = uploadedFiles.findIndex(f => f.id === fileId);
    if (idx === -1) return;
    const removedName = uploadedFiles[idx].fileName;
    uploadedFiles.splice(idx, 1);

    const fileInput = document.getElementById('fileUpload');
    if (fileInput) fileInput.value = '';

    showUploadStatus(`Removed "${removedName}".`);
    renderUploadedFilesList();

    pageState.masterTable.page = 1;
    pageState.summaryTable.page = 1;
    pageState.bankTable.page = 1;
    processData();
}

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

// --- DATA MERGING, DEDUPLICATION & FILTERING --- //
function processData() {
    const showAll = document.getElementById('showAllDates').checked;
    const startStr = document.getElementById('startDate').value;
    const endStr = document.getElementById('endDate').value;

    // 1. Collect all rows from checked/included files
    const activeRows = [];
    uploadedFiles.forEach(fileObj => {
        if (fileObj.included) {
            fileObj.rows.forEach(row => activeRows.push(row));
        }
    });

    // 2. Apply Date Range & Global Lookup filters
    const filteredRawRows = activeRows.filter(row => {
        if (!showAll && startStr && endStr) {
            if (!row.dateKey || row.dateKey < startStr || row.dateKey > endStr) {
                return false;
            }
        }

        if (currentLookup.type === 'id' && currentLookup.value !== '') {
            const formattedQuery = formatStudentId(currentLookup.value).toLowerCase();
            if (
                String(row.id).toLowerCase() !== currentLookup.value &&
                String(row.id).toLowerCase() !== formattedQuery
            ) {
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

    // 3. Group by (Student ID + Calendar Date)
    const groupedByUserDate = {};
    filteredRawRows.forEach(row => {
        const key = `${row.id.toLowerCase()}|${row.dateKey}`;
        if (!groupedByUserDate[key]) {
            groupedByUserDate[key] = {
                validShifts: [],
                blankShifts: []
            };
        }
        if (row.isBlankLeft) {
            groupedByUserDate[key].blankShifts.push(row);
        } else {
            groupedByUserDate[key].validShifts.push(row);
        }
    });

    // 4. Resolve overlaps, back-to-back shifts, blank Left entries, and per-day flooring
    masterEntries = [];
    dailyTotalsList = [];

    Object.values(groupedByUserDate).forEach(group => {
        if (group.validShifts.length > 0) {
            // Valid entries supersede any blank-Left entries on the same calendar day
            const sortedShifts = group.validShifts.slice().sort((a, b) => {
                if (a.startMs !== b.startMs) return a.startMs - b.startMs;
                return a.endMs - b.endMs;
            });

            // Merge overlapping and back-to-back shifts (handles chained overlaps)
            const merged = [];
            sortedShifts.forEach(shift => {
                if (merged.length === 0) {
                    merged.push({ ...shift });
                } else {
                    const prev = merged[merged.length - 1];
                    if (shift.startMs <= prev.endMs) {
                        prev.endMs = Math.max(prev.endMs, shift.endMs);
                    } else {
                        merged.push({ ...shift });
                    }
                }
            });

            let dayTotalMinutes = 0;
            merged.forEach(shift => {
                const elapsedMinutes = Math.max(0, Math.floor((shift.endMs - shift.startMs) / 60000));
                dayTotalMinutes += elapsedMinutes;
                masterEntries.push({
                    originalIndex: masterEntries.length,
                    id: shift.id,
                    grade: shift.grade,
                    lastName: shift.lastName,
                    firstName: shift.firstName,
                    date: shift.date,
                    dateKey: shift.dateKey,
                    timeIn: formatTimeFromMs(shift.startMs),
                    timeOut: formatTimeFromMs(shift.endMs),
                    elapsedMinutes: elapsedMinutes,
                    elapsedDisplay: minutesToHHMM(elapsedMinutes)
                });
            });

            const sample = merged[0];
            dailyTotalsList.push({
                id: sample.id,
                grade: sample.grade,
                lastName: sample.lastName,
                firstName: sample.firstName,
                dateKey: sample.dateKey,
                dayHours: Math.floor(dayTotalMinutes / 60)
            });
        } else if (group.blankShifts.length > 0) {
            // Multiple blank-Left entries on the same day collapse to a single 0:00 entry
            const earliestBlank = group.blankShifts.slice().sort((a, b) => a.startMs - b.startMs)[0];
            masterEntries.push({
                originalIndex: masterEntries.length,
                id: earliestBlank.id,
                grade: earliestBlank.grade,
                lastName: earliestBlank.lastName,
                firstName: earliestBlank.firstName,
                date: earliestBlank.date,
                dateKey: earliestBlank.dateKey,
                timeIn: formatTimeFromMs(earliestBlank.startMs),
                timeOut: formatTimeFromMs(earliestBlank.startMs),
                elapsedMinutes: 0,
                elapsedDisplay: '0:00'
            });

            dailyTotalsList.push({
                id: earliestBlank.id,
                grade: earliestBlank.grade,
                lastName: earliestBlank.lastName,
                firstName: earliestBlank.firstName,
                dateKey: earliestBlank.dateKey,
                dayHours: 0
            });
        }
    });

    // Keep default chronological order
    masterEntries.sort((a, b) => {
        if (a.dateKey !== b.dateKey) return a.dateKey.localeCompare(b.dateKey);
        return a.id.localeCompare(b.id);
    });
    masterEntries.forEach((row, idx) => {
        row.originalIndex = idx;
    });

    renderMaster();
    renderSummary();
    renderBank();
}

// --- RENDER LOGIC --- //
function renderMaster() {
    const tbody = document.getElementById('masterBody');
    const statsBox = document.getElementById('masterStats');
    const paginationBox = document.getElementById('masterPagination');
    tbody.innerHTML = '';

    if (masterEntries.length === 0) {
        currentMasterViewData = [];
        const msg = uploadedFiles.length === 0 ? 'No data loaded.' : 'No data matching criteria.';
        tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;">${msg}</td></tr>`;
        statsBox.style.display = 'none';
        paginationBox.style.display = 'none';
        return;
    }

    let displayData = [...masterEntries];

    if (currentLookup.value !== '') {
        let totalHours = 0;
        const uniqueDates = new Set();
        dailyTotalsList.forEach(d => {
            totalHours += d.dayHours;
            uniqueDates.add(d.dateKey);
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
    const limitVal = pageState.masterTable.limit;
    const itemsPerPage = limitVal === 'all' ? displayData.length : parseInt(limitVal, 10);
    
    const totalPages = Math.ceil(displayData.length / itemsPerPage) || 1;
    pageState.masterTable.totalPages = totalPages;

    if (pageState.masterTable.page > totalPages) pageState.masterTable.page = totalPages;
    if (pageState.masterTable.page < 1) pageState.masterTable.page = 1;
    
    const startIdx = (pageState.masterTable.page - 1) * itemsPerPage;
    const paginatedData = displayData.slice(startIdx, startIdx + itemsPerPage);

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
            <td>${row.elapsedDisplay}</td>
        `;
        tbody.appendChild(tr);
    });

    updatePaginationUI('masterTable');
}

function renderSummary() {
    const tbody = document.getElementById('summaryBody');
    const paginationBox = document.getElementById('summaryPagination');
    tbody.innerHTML = '';

    if (dailyTotalsList.length === 0) {
        currentSummaryViewData = [];
        const msg = uploadedFiles.length === 0 ? 'No data loaded.' : 'No data matching criteria.';
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;">${msg}</td></tr>`;
        paginationBox.style.display = 'none';
        return;
    }

    const aggregated = {};
    dailyTotalsList.forEach(entry => {
        const id = entry.id;
        if (!id) return;
        if (!aggregated[id]) {
            aggregated[id] = {
                id: id,
                grade: entry.grade,
                lastName: entry.lastName,
                firstName: entry.firstName,
                totalHours: 0,
                uniqueDates: new Set()
            };
        }
        aggregated[id].totalHours += entry.dayHours;
        aggregated[id].uniqueDates.add(entry.dateKey);
    });

    let displayData = Object.values(aggregated).map((user, idx) => ({
        originalIndex: idx,
        ...user,
        totalDays: user.uniqueDates.size
    }));

    displayData = applyArraySort(displayData, 'summaryTable', summaryKeys);
    currentSummaryViewData = displayData;

    paginationBox.style.display = 'flex';
    const limitVal = pageState.summaryTable.limit;
    const itemsPerPage = limitVal === 'all' ? displayData.length : parseInt(limitVal, 10);
    
    const totalPages = Math.ceil(displayData.length / itemsPerPage) || 1;
    pageState.summaryTable.totalPages = totalPages;

    if (pageState.summaryTable.page > totalPages) pageState.summaryTable.page = totalPages;
    if (pageState.summaryTable.page < 1) pageState.summaryTable.page = 1;
    
    const startIdx = (pageState.summaryTable.page - 1) * itemsPerPage;
    const paginatedData = displayData.slice(startIdx, startIdx + itemsPerPage);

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

    if (dailyTotalsList.length === 0) {
        currentBankViewData = [];
        const totalCols = 6 + dateKeys.length;
        const msg = uploadedFiles.length === 0 ? 'No data loaded.' : 'No data matching criteria.';
        tbody.innerHTML = `<tr><td colspan="${totalCols}" style="text-align:center;">${msg}</td></tr>`;
        paginationBox.style.display = 'none';
        return;
    }

    const rate = hoursPerBankedDay > 0 ? hoursPerBankedDay : defaultHoursPerBankedDay;

    const aggregated = {};
    dailyTotalsList.forEach(entry => {
        const id = entry.id;
        if (!id) return;
        if (!aggregated[id]) {
            aggregated[id] = {
                id: id,
                grade: entry.grade,
                lastName: entry.lastName,
                firstName: entry.firstName,
                totalHours: 0,
                dailyHours: {}
            };
        }
        aggregated[id].totalHours += entry.dayHours;
        aggregated[id].dailyHours[entry.dateKey] = entry.dayHours;
    });

    let displayData = Object.values(aggregated).map((user, idx) => ({
        originalIndex: idx,
        ...user,
        daysBanked: Math.floor(user.totalHours / rate)
    }));

    displayData = applyArraySort(displayData, 'bankTable', bankKeys);
    currentBankViewData = displayData;

    paginationBox.style.display = 'flex';
    const limitVal = pageState.bankTable.limit;
    const itemsPerPage = limitVal === 'all' ? displayData.length : parseInt(limitVal, 10);
    
    const totalPages = Math.ceil(displayData.length / itemsPerPage) || 1;
    pageState.bankTable.totalPages = totalPages;

    if (pageState.bankTable.page > totalPages) pageState.bankTable.page = totalPages;
    if (pageState.bankTable.page < 1) pageState.bankTable.page = 1;
    
    const startIdx = (pageState.bankTable.page - 1) * itemsPerPage;
    const paginatedData = displayData.slice(startIdx, startIdx + itemsPerPage);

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
        headers = ['Student ID', 'Grade', 'Last Name', 'First Name', 'Date', 'Time In', 'Time Out', 'Elapsed Time (HH:MM)'];
        rows = currentMasterViewData.map(row => [
            row.id,
            row.grade,
            row.lastName,
            row.firstName,
            row.date,
            row.timeIn,
            row.timeOut,
            row.elapsedDisplay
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
    
    if (uploadedFiles.length > 0) {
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
        const dummyDate = new Date("01/01/2000 " + val);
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

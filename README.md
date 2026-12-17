# 5-star-time-tracker

[Link to Website](https://kylenvu.github.io/5-star-time-tracker/)

# Student Time Tracking Dashboard

A browser-based dashboard for uploading student check-in spreadsheets, tracking attendance hours, calculating banked days, and exporting filtered reports to CSV.

---

## Uploading & Managing Files

1. On the **MASTER** tab, click **Choose Files** to upload one or more `.csv`, `.xls`, or `.xlsx` spreadsheets.
2. You can continue adding additional files throughout your session.
3. Once uploaded, files appear under **Included Files** in the top control bar:
   - **Check / Uncheck** a file to include or exclude its data across all tabs.
   - Click **Remove** to remove a file from the current session.

### Expected Spreadsheet Columns
Your input files should include the following headers:

| Column | Description |
| :--- | :--- |
| `Student ID` (or `ID`) | 6-digit student identifier (leading zeros supported) |
| `Grade` | Student grade level (9–12) |
| `Last Name` | Student's last name |
| `First Name` | Student's first name |
| `Arrived` | Check-in date and time (e.g., `11/16/2026 08:43 AM`) |
| `Left` | Check-out date and time (e.g., `11/16/2026 11:27 AM`) |

---

## Dashboard Views

### MASTER
Displays individual attendance entries with **Date**, **Time In**, **Time Out**, and **Elapsed Time (HH:MM)**. When a student lookup is active, a summary banner appears above the table showing that student's **Total Time (Hours)** and **Total Days Checked-In**.

### SUMMARY
Displays one row per student with their **Total Time (Hours)** (calculated in whole hours per day) and **Total Days** attended within the active filters.

### Bank
Displays each student's **Days Banked** alongside a daily breakdown of whole hours logged for every date in the selected range:
- **Days Banked** is calculated as whole days earned based on total accrued hours divided by the **Hours / Banked Day** setting.
- Scroll horizontally to view all dates; the first six columns (`#` through `Days Banked`) remain frozen in place for easy reference.

---

## Controls & Features

### Date Filtering
- Uncheck **Show all dates** and select a start and end date to filter all three tabs to a specific range.
- Keep **Show all dates** checked to display the full range of dates present in your uploaded files.

### Student Lookup
- Search by **Student ID** or by **First / Last Name** to filter all tabs to matching students.
- Press **Enter** or click the corresponding **Search** button to apply, and click **Clear Lookup** to return to the full roster.

### Hours / Banked Day
- Adjust the **Hours / Banked Day** input in the header at any time to immediately recalculate the **Days Banked** column on the **Bank** tab.
- Leaving the field blank automatically restores the default value from `config.json`.

### Sorting & Pagination
- **Sort:** Click any column header to sort ascending (`▲`), descending (`▼`), or off. Click multiple headers in sequence to apply multi-column sorting (numbered badges show sort priority). Click **Clear Column Sorts** to reset all tables.
- **Pagination:** Use the **Rows per page** selector (`10`, `25`, `50`, `100`, or `All`) and navigation buttons (`«`, `‹`, `›`, `»`) to browse large datasets.

### Display Themes
Use the **Dark Mode** and **High Contrast** checkboxes in the top bar to switch between four visual themes:
- Light Mode (Standard)
- Dark Mode (Standard)
- Light Mode + High Contrast
- Dark Mode + High Contrast

### Exporting to CSV
Click **Export View (CSV)** in the top right to download the currently active tab (**MASTER**, **SUMMARY**, or **Bank**) as a `.csv` file. Exports reflect your currently included files, date range, student lookup, and sort order.

---

## Configuration

Maintainers can set the default number of hours required to earn one banked day by editing `config.json` in the repository:

```json
{
    "HOURS_PER_BANKED_DAY": 6
}
```
This value pre-fills the Hours / Banked Day field when the dashboard loads.

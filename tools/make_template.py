"""Builds the INCO HSE yearly data workbook (template v3).

Run:  python3 make_template.py OUTPUT.xlsx [YEAR]
One workbook holds every category. Projects fill it month by month and
upload the same file; the portal's cumulative file uses the same layout.
Column A of every data tab is "Project" (filled automatically from
Instructions!C5), so files from all projects can be combined as they are.
"""
import sys
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side, Protection
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.utils import get_column_letter as L

YEAR = int(sys.argv[2]) if len(sys.argv) > 2 else 2026
ROWS = 1000                       # data rows per tab (rows 4..1003)
FIRST, LAST = 4, 3 + ROWS
PASSWORD = 'inco-hse'             # layout protection only (not a security control)
VERSION = 'v3.0'

NAVY, ORANGE = '0A2540', 'E85D25'
PROJECTS = ['Dubai Workshop', 'INI434', 'INI436', 'INI440', 'INI442', 'INI445', 'INI447', 'INQ428', 'INQ444', 'Duqm Workshop', 'Sohar Workshop']
LISTS = {
  'ObsType': ['Positive', 'Unsafe Act', 'Unsafe Condition'],
  'ObsCat': ['PPE', 'Housekeeping', 'Work at Height', 'Lifting', 'Electrical', 'Hot Work', 'Tools', 'Fire Safety', 'Environment', 'Other'],
  'OpenClosed': ['Open', 'Closed'],
  'TrType': ['HSE Induction', 'Internal', 'External'],
  'IncType': ['Fatality', 'Lost Time Injury (LTI)', 'Restricted Workday Case (RWC)', 'Medical Treatment Case (MTC)', 'First Aid Case (FAC)', 'Occupational Illness', 'Heat Illness', 'Serious Dangerous Occurrence', 'Vehicle / Traffic Incident', 'Security Breach', 'Fire Incident', 'Equipment / Property Damage', 'Environmental Incident'],
  'SubAppr': ['Submitted', 'Approved'],
  'MeetType': ['Welfare Committee', 'HSE Performance with Site Management', 'Internal HSE Meeting'],
  'DocType': ['HSE Plan', 'Emergency Response Plan', 'Method Statement', 'Traffic Management Plan', 'Waste Management Plan', 'Lifting Plan', 'Fire Safety Plan', 'Heat Stress Plan', 'Other'],
  'InspType': ['Senior Management', 'Camp', 'Focused'],
  'AuditType': ['Internal', 'Cross Area', 'External'],
  'ApprType': ['Appreciation Issued', 'Recognition from Client'],
  'ErtRole': ['ERT Leader', 'Fire Warden', 'First Aider', 'Rescue Team', 'Spill Response'],
  'Shift': ['Day', 'Night'],
  'DrillType': ['Fire Evacuation', 'First Aid', 'Chemical Spill', 'Confined Space Rescue', 'Work at Height Rescue', 'Gas Leak', 'Other'],
  'DrillStatus': ['Planned', 'Conducted', 'Missed'],
  'YesNo': ['Yes', 'No'],
  'Projects': PROJECTS,
}
# tab, title, note, tab colour, columns: (header, kind, width[, list or formula])
# kind: date | int | dec | text | list | calc
TABS = [
 ('HSE Snapshot', '1 · HSE SNAPSHOT', 'One row per month. Month = 1st day of the month (e.g. 01-Jan-%d).' % YEAR, NAVY, [
   ('Month', 'date', 13), ('INCO Direct Employees', 'int', 13), ('INCO Indirect Employees', 'int', 13),
   ('Subcontractor Direct Employees', 'int', 15), ('Subcontractor Indirect Employees', 'int', 15), ('Worked Days', 'int', 10),
   ('HSE Staff on Site', 'int', 11), ('Normal Hours', 'int', 13), ('Overtime Hours', 'int', 13),
   ('Total Manpower', 'calc', 13, '=IF(C{r}="","",SUM(C{r}:F{r}))'), ('Total Man-hours', 'calc', 14, '=IF(I{r}="","",I{r}+J{r})')]),
 ('Incidents', '2 · LAGGING · INCIDENTS', 'One row per incident. Days Lost is required for an LTI. Status: Open until the investigation is closed.', 'A32D2D', [
   ('Date', 'date', 13), ('Incident Type', 'list', 30, 'IncType'), ('Incident Ref', 'text', 14), ('Location', 'text', 18),
   ('Description', 'text', 40), ('Days Lost', 'int', 10), ('Status', 'list', 11, 'OpenClosed')]),
 ('Monthly Figures', '2–3 · MONTHLY FIGURES', 'One row per month: counts for the month, and legal compliance Yes / No.', '1D9E75', [
   ('Month', 'date', 13), ('Near Miss Reports', 'int', 12), ('HSE Escalations', 'int', 12), ('HSE Campaigns', 'int', 12),
   ('Toolbox Talk Sessions', 'int', 12), ('Legal H&S Compliance', 'list', 14, 'YesNo'), ('Legal Environmental Compliance', 'list', 16, 'YesNo')]),
 ('Observations', '3 · LEADING · HSE OBSERVATIONS', 'One row per observation. The dashboard shows positive observations.', '1D9E75', [
   ('Date', 'date', 13), ('Observation Type', 'list', 16, 'ObsType'), ('Category', 'list', 16, 'ObsCat'), ('Area', 'text', 18),
   ('Description', 'text', 40), ('Status', 'list', 11, 'OpenClosed'), ('Observed By', 'text', 18)]),
 ('Trainings', '3 · LEADING · HSE TRAININGS', 'One row per training session. Man-hours = Attendees × Duration.', '1D9E75', [
   ('Date', 'date', 13), ('Training Type', 'list', 15, 'TrType'), ('Training Title', 'text', 28), ('Trainer / Provider', 'text', 20),
   ('No. of Attendees', 'int', 11), ('Duration (hrs)', 'dec', 10), ('Training Man-hours', 'calc', 12, '=IF(OR(F{r}="",G{r}=""),"",F{r}*G{r})')]),
 ('Inspections', '3 · LEADING · INSPECTIONS', 'One row per inspection.', '1D9E75', [
   ('Date', 'date', 13), ('Inspection Type', 'list', 18, 'InspType'), ('Area', 'text', 20), ('Inspected By', 'text', 20), ('Report Ref', 'text', 14)]),
 ('Meetings', '3 · LEADING · MEETINGS', 'One row per meeting.', '1D9E75', [
   ('Date', 'date', 13), ('Meeting Type', 'list', 34, 'MeetType'), ('Chaired By', 'text', 20), ('No. of Attendees', 'int', 11), ('MOM Ref', 'text', 14)]),
 ('Audits', '3 · LEADING · AUDITS', 'One row per audit. Status = whether the audit findings are closed out.', '1D9E75', [
   ('Date', 'date', 13), ('Audit Type', 'list', 13, 'AuditType'), ('Audited By', 'text', 20), ('No. of Findings', 'int', 11),
   ('Status', 'list', 11, 'OpenClosed'), ('Date Closed', 'date', 13)]),
 ('Appreciation', '3 · LEADING · REWARDS & RECOGNITIONS', 'One row per reward given or recognition received from the client.', '1D9E75', [
   ('Date', 'date', 13), ('Type', 'list', 24, 'ApprType'), ('Recipient', 'text', 24), ('Reason', 'text', 36)]),
 ('Waste', '4 · WASTE MANAGEMENT (kg)', 'One row per month. All quantities in kg.', '8C5A2B', [
   ('Month', 'date', 13), ('General Waste (kg)', 'dec', 12), ('Food Waste (kg)', 'dec', 12), ('Metal Waste (kg)', 'dec', 12),
   ('Wooden Waste (kg)', 'dec', 12), ('Paper and Cardboard (kg)', 'dec', 13), ('Plastic Waste (kg)', 'dec', 12),
   ('Hazardous Waste Solid (kg)', 'dec', 13), ('Hazardous Waste Liquid (kg)', 'dec', 13), ('Recycled / Diverted (kg)', 'dec', 13),
   ('Total Waste (kg)', 'calc', 13, '=IF(B{r}="","",SUM(C{r}:J{r}))')]),
 ('Risk Assessments', '5 · RISK ASSESSMENTS', 'One row per risk assessment.', '5E5E5E', [
   ('RA Ref', 'text', 14), ('RA Title', 'text', 34), ('Date Submitted', 'date', 13), ('Status', 'list', 12, 'SubAppr'), ('Date Approved', 'date', 13)]),
 ('Documents', '5 · HSE DOCUMENTS & PLANS', 'One row per document.', '5E5E5E', [
   ('Doc Ref', 'text', 14), ('Document Title', 'text', 34), ('Document Type', 'list', 22, 'DocType'), ('Date Submitted', 'date', 13),
   ('Status', 'list', 12, 'SubAppr'), ('Date Approved', 'date', 13)]),
 ('ERT', '5 · EMERGENCY RESPONSE TEAM', 'Current ERT members. Update when members change.', '5E5E5E', [
   ('Name', 'text', 24), ('Staff ID', 'text', 12), ('ERT Role', 'list', 16, 'ErtRole'), ('Shift', 'list', 9, 'Shift'), ('Certificate Expiry', 'date', 13)]),
 ('Mock Drills', '5 · MOCK DRILL SCHEDULE', "Enter the year's plan, then update Status, Actual Date, Participants and Response Time.", '5E5E5E', [
   ('Planned Date', 'date', 13), ('Drill Type', 'list', 22, 'DrillType'), ('Area', 'text', 18), ('Status', 'list', 12, 'DrillStatus'),
   ('Actual Date', 'date', 13), ('Participants', 'int', 11), ('Response Time (min)', 'dec', 12)]),
]

thin = Side(style='thin', color='C9D1DB')
BOX = Border(left=thin, right=thin, top=thin, bottom=thin)
H_FONT = Font(name='Calibri', bold=True, size=10, color='FFFFFF')
FMT = {'date': 'dd-mmm-yyyy', 'int': '#,##0', 'dec': '#,##0.0', 'text': '@', 'list': 'General', 'calc': '#,##0'}

wb = Workbook()
ins = wb.active; ins.title = 'Instructions'
lists = wb.create_sheet('Lists'); lists.sheet_state = 'hidden'
ref = {}
for j, (name, vals) in enumerate(LISTS.items(), start=1):
    lists.cell(1, j, name).font = Font(bold=True)
    for i, v in enumerate(vals, start=2): lists.cell(i, j, v)
    ref[name] = "=Lists!$%s$2:$%s$%d" % (L(j), L(j), len(vals) + 1)

# ---- Instructions ----
ins.sheet_view.showGridLines = False
ins.column_dimensions['A'].width = 3; ins.column_dimensions['B'].width = 30; ins.column_dimensions['C'].width = 100
ins['B1'] = 'INCO GROUP – HSE YEARLY DATA WORKBOOK'; ins['B1'].font = Font(bold=True, size=15, color=NAVY)
ins['B2'] = 'Corporate HSE Department · one workbook for all HSE categories · upload this same file to the HSE Portal every month'; ins['B2'].font = Font(size=10, color='595959')
for r, (k, v) in enumerate([('Template version', VERSION), ('Project', ''), ('Year', YEAR)], start=4):
    ins.cell(r, 2, k).font = Font(bold=True)
    c = ins.cell(r, 3, v); c.font = Font(bold=True, size=12)
    if k != 'Template version':
        c.fill = PatternFill('solid', fgColor='FFF7D6'); c.protection = Protection(locked=False); c.border = BOX
dv = DataValidation(type='list', formula1=ref['Projects'], allow_blank=True); ins.add_data_validation(dv); dv.add('C5')
steps = [
 ('1. Your project', 'Your project name is filled in C5 when you download the workbook from the portal. Check it, and check the year in C6. The portal refuses a file for another project.'),
 ('2. One file for the whole year', "Keep this file. Every month open the SAME file, add the new month's rows BELOW the existing rows, save, and upload it to the portal."),
 ('3. Never delete old months', "Each upload replaces your project's data for the year with what is in this file. Deleting January rows would remove January from the portal."),
 ('4. Corrections', 'To fix an earlier month, correct the row here and upload again. Corporate approves every upload before it counts.'),
 ('5. Use the dropdowns', 'Orange-header columns must use the dropdown values, so all projects report the same way.'),
 ('6. Protected layout', 'Only the white data cells and C5/C6 can be typed in. Headers, formulas and tabs are locked. Grey columns calculate by themselves. Column A (Project) fills in automatically.'),
 ('7. File name', 'Save as  <Project>_HSE_<Year>.xlsx   e.g.  DubaiWorkshop_HSE_%d.xlsx' % YEAR),
 ('8. Deadline', 'Upload by the deadline day of the following month (shown in the portal; normally the 5th). In January, download a fresh workbook for the new year.'),
]
ins['B8'] = 'How to use'; ins['B8'].font = Font(bold=True, size=12, color=NAVY)
for i, (a, b) in enumerate(steps, start=9):
    ins.cell(i, 2, a).font = Font(bold=True); c = ins.cell(i, 3, b); c.alignment = Alignment(wrap_text=True, vertical='top'); ins.row_dimensions[i].height = 30
r = 9 + len(steps) + 1
ins.cell(r, 2, 'Tabs').font = Font(bold=True, size=12, color=NAVY)
groups = [('1 · HSE Snapshot', 'HSE Snapshot'), ('2 · Lagging indicators', 'Incidents, Monthly Figures (legal compliance)'), ('3 · Leading indicators', 'Monthly Figures (near miss, escalations, campaigns, toolbox talks), Observations, Trainings, Inspections, Meetings, Audits, Appreciation'), ('4 · Waste management', 'Waste'), ('5 · Documents & emergency', 'Risk Assessments, Documents, ERT, Mock Drills')]
for i, (a, b) in enumerate(groups, start=r + 1): ins.cell(i, 2, a).font = Font(bold=True); ins.cell(i, 3, b)

# ---- data tabs ----
for name, title, note, color, cols in TABS:
    ws = wb.create_sheet(name); ws.sheet_properties.tabColor = color; ws.sheet_view.showGridLines = False
    allc = [('Project', 'calc', 16, '=IF(B{r}="","",Instructions!$C$5)')] + cols
    ws['A1'] = title; ws['A1'].font = Font(bold=True, size=13, color=NAVY)
    ws['A2'] = note + '  Fill white cells; grey cells calculate.'; ws['A2'].font = Font(size=9, color='595959')
    ws.row_dimensions[3].height = 36
    for j, col in enumerate(allc, start=1):
        h, kind, width = col[0], col[1], col[2]
        ws.column_dimensions[L(j)].width = width
        c = ws.cell(3, j, h); c.font = H_FONT; c.border = BOX
        c.fill = PatternFill('solid', fgColor=ORANGE if kind == 'list' else NAVY)
        c.alignment = Alignment(wrap_text=True, vertical='center', horizontal='center')
        calc = kind == 'calc'
        for rr in range(FIRST, LAST + 1):
            cell = ws.cell(rr, j)
            if calc: cell.value = col[3].format(r=rr); cell.fill = PatternFill('solid', fgColor='F2F2F2')
            cell.number_format = FMT[kind]; cell.border = BOX; cell.font = Font(size=10)
            cell.protection = Protection(locked=calc)
        rng = '%s%d:%s%d' % (L(j), FIRST, L(j), LAST)
        v = None
        if kind == 'date': v = DataValidation(type='date', operator='between', formula1='DATE(2020,1,1)', formula2='DATE(2040,12,31)', showErrorMessage=True, errorTitle=h, error='Enter a date, e.g. 15-Dec-%d.' % YEAR)
        elif kind == 'int': v = DataValidation(type='whole', operator='greaterThanOrEqual', formula1='0', showErrorMessage=True, errorTitle=h, error='Enter a whole number (0 or more).')
        elif kind == 'dec': v = DataValidation(type='decimal', operator='greaterThanOrEqual', formula1='0', showErrorMessage=True, errorTitle=h, error='Enter a number (0 or more).')
        elif kind == 'list': v = DataValidation(type='list', formula1=ref[col[3]], allow_blank=True, showErrorMessage=True, errorTitle=h, error='Choose a value from the list.')
        if v: ws.add_data_validation(v); v.add(rng)
    ws.freeze_panes = 'B4'
    ws.protection.sheet = True; ws.protection.password = PASSWORD
    ws.protection.insertRows = True; ws.protection.deleteRows = True; ws.protection.formatColumns = False; ws.protection.autoFilter = False; ws.protection.sort = False

ins.protection.sheet = True; ins.protection.password = PASSWORD
lists.protection.sheet = True; lists.protection.password = PASSWORD
wb.security.workbookPassword = PASSWORD; wb.security.lockStructure = True
wb.save(sys.argv[1])
print('saved', sys.argv[1])

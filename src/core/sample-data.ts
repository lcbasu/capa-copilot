import type { Severity } from './types';
import { renderStructuredFields, type StructuredFields } from './text';

/**
 * Sample plant data for demos. Fictional company, parts and suppliers; every issue is
 * labelled capa-demo and says DEMO DATA in its description.
 */
export const DEMO_LABEL = 'capa-demo';
export const NC_LABEL = 'nonconformance';
export const DEMO_BANNER = 'DEMO DATA: sample plant loaded by CAPA Copilot (fictional parts and suppliers).';

export interface SampleCase {
  /** Stable sample id, used to keep loading idempotent (stored as label capa-demo-<id>). */
  id: string;
  summary: string;
  resolved: boolean;
  /** For open cases: the sample id of the planted near-twin in history. */
  twin?: string;
  part: string;
  line: string;
  supplier?: string;
  supplierLot?: string;
  severity: Severity;
  quantity: string;
  detectedAt: string;
  defect: string;
  rootCause?: string;
  correctiveAction?: string;
}

type Row = [
  id: string,
  summary: string,
  part: string,
  line: string,
  supplier: string,
  lot: string,
  severity: Severity,
  quantity: string,
  detectedAt: string,
  defect: string,
  rootCause: string,
  correctiveAction: string,
];

const APEX = 'Apex Castings (demo)';
const NORTH = 'Northfield Steel (demo)';
const KESTREL = 'Kestrel Plastics (demo)';
const DELTA = 'Delta Fasteners (demo)';
const MERIDIAN = 'Meridian Coatings (demo)';

/** 40 closed nonconformances with recorded root cause and corrective action. */
const RESOLVED: Row[] = [
  ['R01', 'Bore oversize on housing H-220, line 3', 'H-220 Housing', 'Line 3 (CNC)', APEX, 'L-0877', 'Major', '22 of 350', 'In-process CMM check',
    'Main bore diameter oversize, 42.06 mm against 42.00 +0.03 mm; diameter grows across the shift', 'Worn boring bar insert; no tool-life limit on the boring operation', 'Tool-life limit of 1,200 parts on the boring bar with counter in the CNC; bore checked every 50 parts'],
  ['R02', 'Bore taper on housing H-200, line 3', 'H-200 Housing', 'Line 3 (CNC)', APEX, 'L-0702', 'Major', '15 of 280', 'Final inspection',
    'Bore taper 0.04 mm over length; bore diameter out of tolerance at the bottom of the bore', 'Fixture clamp torque too high, distorting the casting during boring', 'Torque-limited clamp wrench and torque check at setup added to the setup sheet'],
  ['R03', 'Burrs on mounting holes, housing H-220', 'H-220 Housing', 'Line 3 (CNC)', APEX, 'L-0912', 'Minor', '60 of 400', 'Assembly line feedback',
    'Burrs on the four mounting holes; fasteners bind during assembly', 'Casting flash on the supplier side plus a dull deburr tool', 'Supplier added flash removal check; deburr tool changed every shift'],
  ['R04', 'Porosity leak on housing H-220, pressure test', 'H-220 Housing', 'Line 3 (CNC)', APEX, 'L-0655', 'Critical', '9 of 300', 'Leak test station',
    'Porosity leak at the pressure test; casting porosity visible in the sealing face after machining', 'Supplier skipped the melt degassing step on two heats, confirmed by X-ray', 'SCAR to supplier: degassing logged per heat; incoming X-ray sampling of 5 parts per lot'],
  ['R05', 'Shaft S-410 OD undersize at grinding, line 2', 'S-410 Shaft', 'Line 2 (grinding)', NORTH, 'N-3310', 'Major', '41 of 500', 'Final gauge',
    'Shaft outer diameter undersize after grinding, 19.97 mm against 20.00 -0.02 mm', 'Grinding wheel dresser compensation drift after a wheel change', 'In-process gauging with automatic size compensation; first-off check after every dress'],
  ['R06', 'Shaft S-420 surface finish rough after turning', 'S-420 Shaft', 'Line 2 (turning)', NORTH, 'N-3290', 'Minor', '30 of 450', 'Surface roughness check',
    'Surface finish Ra 1.6 against Ra 0.8 required on the bearing journal', 'Wrong insert grade loaded after changeover', 'Insert grade added to the setup sheet with photo; changeover checklist sign-off'],
  ['R07', 'Shaft S-400 runout over limit', 'S-400 Shaft', 'Line 2 (grinding)', NORTH, 'N-3104', 'Major', '18 of 600', 'Final inspection',
    'Total runout 0.05 mm against 0.02 mm maximum', 'Worn centre in the grinder tailstock', 'Tailstock centre replaced; centre condition added to weekly preventive maintenance'],
  ['R08', 'Cracked weld bead on bracket B-118, robot cell 5', 'B-118 Bracket', 'Robot cell 5 (welding)', NORTH, 'N-2988', 'Critical', '12 of 240', 'Dye penetrant test',
    'Cracked weld bead at the gusset joint; crack found by dye penetrant', 'Worn contact tip and drifting wire feed speed on the weld robot', 'Contact tip changed every 400 welds; wire feed speed monitored with alarm'],
  ['R09', 'Bracket B-120 hole position out of tolerance', 'B-120 Bracket', 'Press line 4', NORTH, 'N-3001', 'Major', '75 of 1,000', 'Gauge check at assembly',
    'Hole position off by 0.4 mm; bracket will not fit the mating frame', 'Pilot pin in the progressive die worn', 'Die pilot pins replaced; pilot pin wear added to die maintenance every 50,000 hits'],
  ['R10', 'Bracket B-118 bent flange after forming', 'B-118 Bracket', 'Press line 4', NORTH, 'N-2950', 'Minor', '40 of 800', 'Visual inspection',
    'Flange angle 87 degrees against 90 +/-1 degrees', 'Material hardness at the top of the spec range causing springback', 'Springback compensation in the die; hardness checked on incoming coil'],
  ['R11', 'Paint peeling on cover C-305 after cross-hatch test', 'C-305 Cover', 'Paint line', MERIDIAN, 'M-118', 'Major', '120 of 900', 'Cross-hatch adhesion test',
    'Paint adhesion failure; paint peels at cross-hatch test, class 3 against class 1 required', 'Pretreatment phosphate bath concentration low; daily titration missed', 'Automatic titration with dosing pump; bath check each shift added to the control plan'],
  ['R12', 'Orange peel finish on cover C-300', 'C-300 Cover', 'Paint line', MERIDIAN, 'M-102', 'Minor', '200 of 1,500', 'Visual inspection',
    'Orange peel texture on painted surface outside the appearance standard', 'Gun-to-part distance changed after robot reprogramming', 'Robot path locked and verified with a distance gauge after any program change'],
  ['R13', 'Dents on cover C-300 after packing', 'C-300 Cover', 'Packing area', 'In-house', '', 'Minor', '35 of 700', 'Customer receiving inspection',
    'Dents on the cover edges found at customer receiving', 'Covers packed without separators after packaging change', 'Packaging instruction updated with separators; packing audit each shift'],
  ['R14', 'Short shot on molded clip K-210', 'K-210 Clip', 'Molding cell 1', KESTREL, 'K-5521', 'Major', '300 of 5,000', 'Vision system',
    'Short shot: clip latch not fully formed', 'Wet resin: dryer temperature set 20 C low after maintenance', 'Dryer temperature interlocked with the press; resin moisture checked each lot'],
  ['R15', 'Flash on molded clip K-210 parting line', 'K-210 Clip', 'Molding cell 1', KESTREL, 'K-5530', 'Minor', '450 of 6,000', 'Visual inspection',
    'Flash along the parting line, 0.3 mm', 'Mold parting line damaged; mold not cleaned per schedule', 'Mold repaired; parting line cleaning added to the mold maintenance plan'],
  ['R16', 'Sink marks on molded knob K-230', 'K-230 Knob', 'Molding cell 2', KESTREL, 'K-5602', 'Minor', '220 of 4,000', 'Visual inspection',
    'Sink marks on the knob face above the rib', 'Hold pressure time too short in the process recipe', 'Process recipe corrected and locked; recipe change needs engineering approval'],
  ['R17', 'Gear G-500 tooth profile error', 'G-500 Gear', 'Line 1 (hobbing)', NORTH, 'N-3220', 'Major', '27 of 400', 'Gear analyser',
    'Tooth profile deviation 18 microns against 10 microns allowed', 'Hob resharpened with the wrong profile', 'Hob resharpening supplier audited; every resharpened hob checked before use'],
  ['R18', 'Gear G-510 noise at end-of-line test', 'G-510 Gear', 'Line 1 (assembly)', NORTH, 'N-3231', 'Major', '14 of 300', 'End-of-line noise test',
    'Gear noise above limit at end-of-line test; nicks on tooth flanks', 'Gears handled loose in bins, causing nicks', 'Dedicated dunnage trays; handling instruction and operator training'],
  ['R19', 'Valve body V-610 leak at port thread', 'V-610 Valve body', 'Line 4 (CNC)', APEX, 'L-0730', 'Critical', '11 of 250', 'Leak test station',
    'Leak at the port thread during pressure test', 'Thread mill programme offset entered wrong after tool change', 'Tool offset verification step with probe after each tool change'],
  ['R20', 'Valve body V-610 bore scratches', 'V-610 Valve body', 'Line 4 (CNC)', APEX, 'L-0744', 'Minor', '50 of 300', 'Visual inspection',
    'Scratches in the spool bore, visible under light', 'Chips recut due to a blocked coolant nozzle', 'Coolant nozzle check at start of shift; coolant filter changed weekly'],
  ['R21', 'Flange F-720 flatness out of tolerance', 'F-720 Flange', 'Line 4 (CNC)', NORTH, 'N-3140', 'Major', '33 of 420', 'CMM audit',
    'Face flatness 0.08 mm against 0.03 mm maximum', 'Clamping sequence in the work instruction not followed', 'Clamping sequence poka-yoke with numbered clamps; operator training'],
  ['R22', 'Pin P-050 length out of tolerance', 'P-050 Pin', 'Line 5 (cut-off)', DELTA, 'D-7710', 'Minor', '800 of 20,000', 'SPC chart alarm',
    'Pin length 24.7 mm against 25.0 +/-0.1 mm', 'Bar stop loosened by vibration', 'Bar stop with locking screw; length checked every 500 parts'],
  ['R23', 'Fastener torque failures on housing H-200 cover', 'H-200 Housing', 'Line 3 (assembly)', DELTA, 'D-7655', 'Major', '64 of 900', 'Torque audit',
    'Cover fasteners below torque spec at audit', 'Torque tool out of calibration', 'Torque tools added to calibration system with 3-month interval; daily torque check'],
  ['R24', 'Wrong label on shipped housings H-220', 'H-220 Housing', 'Packing area', 'In-house', '', 'Major', '1 box of 40', 'Customer complaint',
    'Box label showed H-200 part number for H-220 parts', 'Label printed from the previous job; no label-to-part verification', 'Barcode scan of part and label before sealing the box'],
  ['R25', 'Bracket B-120 zinc coating thin', 'B-120 Bracket', 'Plating (outsourced)', MERIDIAN, 'M-130', 'Major', '500 of 2,000', 'Salt spray test',
    'Zinc coating thickness 5 microns against 8 microns minimum; early red rust', 'Supplier plating line current density low', 'Supplier corrective action; coating thickness certificate required per lot'],
  ['R26', 'Shaft S-410 heat treat hardness low', 'S-410 Shaft', 'Heat treat (outsourced)', NORTH, 'N-3275', 'Critical', '120 of 500', 'Hardness test',
    'Surface hardness 52 HRC against 58-62 HRC', 'Furnace temperature controller fault at the heat treater', 'Heat treater added furnace temperature alarm; hardness check per batch at incoming'],
  ['R27', 'Housing H-240 machining chatter marks', 'H-240 Housing', 'Line 3 (CNC)', APEX, 'L-0811', 'Minor', '25 of 300', 'Visual inspection',
    'Chatter marks on the milled face', 'Spindle bearing wear on machine 3B', 'Spindle bearings replaced; vibration monitoring on spindle'],
  ['R28', 'Housing H-220 thread damage on M8 holes', 'H-220 Housing', 'Line 3 (CNC)', APEX, 'L-0860', 'Minor', '18 of 400', 'Thread gauge check',
    'M8 threads fail go gauge', 'Tap worn beyond life; tap breakage not detected', 'Tap life limit and spindle load monitoring for breakage'],
  ['R29', 'Cover C-305 colour mismatch', 'C-305 Cover', 'Paint line', MERIDIAN, 'M-125', 'Minor', '150 of 900', 'Colour measurement',
    'Colour delta E 2.1 against 1.0 maximum', 'New powder batch from the supplier outside colour tolerance', 'Incoming colour check on every powder batch against master panel'],
  ['R30', 'Clip K-210 brittle, breaking at assembly', 'K-210 Clip', 'Molding cell 1', KESTREL, 'K-5540', 'Major', '600 of 5,000', 'Assembly line feedback',
    'Clips break when snapped into place', 'Regrind ratio above 25% in the resin mix', 'Regrind ratio limited to 15% with a metered blender'],
  ['R31', 'Gear G-500 bore diameter undersize', 'G-500 Gear', 'Line 1 (turning)', NORTH, 'N-3225', 'Major', '20 of 400', 'Air gauge check',
    'Gear bore undersize, does not fit the shaft', 'Air gauge master out of calibration', 'Gauge masters added to calibration system; daily master check'],
  ['R32', 'Bracket B-118 missing weld nut', 'B-118 Bracket', 'Robot cell 5 (welding)', DELTA, 'D-7690', 'Major', '8 of 240', 'Customer complaint',
    'Weld nut missing on bracket', 'Nut feeder jam not detected by the robot cell', 'Nut presence sensor with interlock before weld'],
  ['R33', 'Valve body V-620 porosity on sealing face', 'V-620 Valve body', 'Line 4 (CNC)', APEX, 'L-0790', 'Major', '16 of 200', 'Visual inspection',
    'Porosity holes on the machined sealing face', 'Casting gate design causing shrinkage at the sealing face', 'Supplier changed gating; X-ray on first articles from new tooling'],
  ['R34', 'Shaft S-420 keyway width oversize', 'S-420 Shaft', 'Line 2 (milling)', NORTH, 'N-3300', 'Minor', '28 of 450', 'Final gauge',
    'Keyway width 6.06 mm against 6.00 +0.03 mm', 'Wrong cutter diameter picked from the tool crib', 'Tool crib labels with colour code; cutter diameter checked at setup'],
  ['R35', 'Housing H-200 cracked mounting ear', 'H-200 Housing', 'Line 3 (assembly)', APEX, 'L-0720', 'Critical', '5 of 280', 'Customer complaint',
    'Mounting ear cracked after bolt tightening at customer', 'Cold shut in the casting at the ear', 'Supplier process change for pour temperature; dye penetrant check of ears for 3 months'],
  ['R36', 'Cover C-300 scratches from conveyor', 'C-300 Cover', 'Paint line', 'In-house', '', 'Minor', '90 of 1,500', 'Visual inspection',
    'Scratches on painted face after unloading', 'Conveyor hooks worn and contacting the painted face', 'Hooks replaced with coated hooks; hook inspection weekly'],
  ['R37', 'Pin P-050 surface rust at receiving', 'P-050 Pin', 'Receiving', DELTA, 'D-7725', 'Minor', '2 boxes of 10', 'Receiving inspection',
    'Surface rust on pins in two boxes', 'Pins stored without corrosion inhibitor in humid storage at supplier', 'Supplier added VCI packaging; storage humidity checks'],
  ['R38', 'Knob K-230 colour streaks', 'K-230 Knob', 'Molding cell 2', KESTREL, 'K-5610', 'Minor', '310 of 4,000', 'Visual inspection',
    'Colour streaks on the knob face', 'Masterbatch dosing unit miscalibrated', 'Dosing unit calibration added to the weekly checklist'],
  ['R39', 'Flange F-720 bolt hole pitch error', 'F-720 Flange', 'Line 4 (CNC)', NORTH, 'N-3150', 'Major', '12 of 420', 'CMM audit',
    'Bolt hole pitch circle diameter off by 0.15 mm', 'CNC programme edited without revision control', 'Programme revision control with DNC; edits need sign-off'],
  ['R40', 'Gear G-510 burrs on teeth after hobbing', 'G-510 Gear', 'Line 1 (hobbing)', NORTH, 'N-3240', 'Minor', '70 of 300', 'Visual inspection',
    'Burrs along tooth edges after hobbing', 'Deburring brush worn down', 'Brush wear limit and replacement interval added to the operator checklist'],
];

/** 5 open nonconformances; each has a planted near-twin in RESOLVED. */
const OPEN_ROWS: { row: Row; twin: string }[] = [
  {
    twin: 'R01',
    row: ['O01', 'Bore diameter out of tolerance, housing H-220, line 3', 'H-220 Housing', 'Line 3 (CNC)', APEX, 'L-0912', 'Major', '37 of 400', 'In-process CMM check',
      'Main bore diameter oversize, 42.07 mm against 42.00 +0.03 mm; bore diameter drifting up through the shift', '', ''],
  },
  {
    twin: 'R05',
    row: ['O02', 'Shaft S-410 outer diameter undersize after grinding, line 2', 'S-410 Shaft', 'Line 2 (grinding)', NORTH, 'N-3402', 'Major', '26 of 500', 'Final gauge',
      'Shaft outer diameter undersize after grinding, 19.96 mm against 20.00 -0.02 mm, started after a wheel change', '', ''],
  },
  {
    twin: 'R08',
    row: ['O03', 'Weld crack at bracket B-118 gusset, robot cell 5', 'B-118 Bracket', 'Robot cell 5 (welding)', NORTH, 'N-3410', 'Critical', '7 of 240', 'Dye penetrant test',
      'Cracked weld at the gusset joint found by dye penetrant; weld bead irregular', '', ''],
  },
  {
    twin: 'R11',
    row: ['O04', 'Paint adhesion failure on cover C-305, paint line', 'C-305 Cover', 'Paint line', MERIDIAN, 'M-140', 'Major', '95 of 900', 'Cross-hatch adhesion test',
      'Paint peels at the cross-hatch adhesion test, class 4 against class 1 required', '', ''],
  },
  {
    twin: 'R04',
    row: ['O05', 'Porosity leak on housing H-220 at pressure test, lot L-0912', 'H-220 Housing', 'Line 3 (CNC)', APEX, 'L-0912', 'Critical', '6 of 400', 'Leak test station',
      'Porosity leak at the pressure test; porosity visible in the machined sealing face', '', ''],
  },
];

function fromRow(r: Row, resolved: boolean, twin?: string): SampleCase {
  const [id, summary, part, line, supplier, lot, severity, quantity, detectedAt, defect, rootCause, correctiveAction] = r;
  const c: SampleCase = { id, summary, resolved, part, line, severity, quantity, detectedAt, defect };
  if (supplier) c.supplier = supplier;
  if (lot) c.supplierLot = lot;
  if (rootCause) c.rootCause = rootCause;
  if (correctiveAction) c.correctiveAction = correctiveAction;
  if (twin) c.twin = twin;
  return c;
}

export const SAMPLE_CASES: SampleCase[] = [
  ...RESOLVED.map((r) => fromRow(r, true)),
  ...OPEN_ROWS.map(({ row, twin }) => fromRow(row, false, twin)),
];

/** Description text for a sample case, in the structured template the parser reads. */
export function sampleDescription(c: SampleCase): string {
  const fields: StructuredFields = {
    part: c.part,
    line: c.line,
    supplier: c.supplier,
    supplierLot: c.supplierLot,
    severity: c.severity,
    quantity: c.quantity,
    detectedAt: c.detectedAt,
    defect: c.defect,
    rootCause: c.rootCause,
    correctiveAction: c.correctiveAction,
  };
  return [DEMO_BANNER, ...renderStructuredFields(fields)].join('\n');
}

export function sampleLabel(c: SampleCase): string {
  return `${DEMO_LABEL}-${c.id.toLowerCase()}`;
}

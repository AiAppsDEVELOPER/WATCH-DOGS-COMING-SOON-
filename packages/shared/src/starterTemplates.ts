// Starter report templates (carried over from Watch Dogs v1). The setup script publishes these once;
// after that they're edited in the app under Setup → Report templates.

import type { TemplateInput } from './schemas/reports.js';

export const INCIDENT_TYPES: string[] = [
  'Disturbance / Forced Entry', 'Disturbance / Forced Entry - Attempted', 'Disturbance / Indecent Exposure / Behavior',
  'Disturbance / Liquor Offence', 'Disturbance / Loitering', 'Disturbance / Mischief (nuisance)', 'Disturbance / Noise',
  'Disturbance / Obscene / Harassing Calls', 'Disturbance / Other', 'Disturbance / Soliciting', 'Disturbance / Threats',
  'Disturbance / Unauthorized Advertising', 'Disturbance / Vandalism', 'Elevator / Interior Damage', 'Elevator / Malfunction',
  'Elevator / Misuse', 'Elevator / Other', 'Elevator / Person(s) Injured', 'Elevator / Person(s) Trapped', 'Elevator / Service',
  'Elevator / Stalled', 'Emergency / Bomb Threat', 'Emergency / Fatality on Premises', 'Emergency / Fire / Smoke Report',
  'Emergency / Gas Leak', 'Emergency / Hazardous Substance', 'Emergency / Medical', 'Emergency / Other', 'Emergency / Power Failure',
  'Entry Denied', 'Equipment / Equipment Inspection', 'Equipment / Failure', 'Equipment / Misuse', 'Equipment / Other',
  'Equipment / Request', 'Escalator / Malfunction', 'Escalator / Misuse', 'Escalator / Person(s) Trapped', 'Escalator / Service',
  'Fire Equipment / Extinguishing System', 'Fire Equipment / Fire Equipment Inspection', 'Fire Equipment / Inspection Date Due',
  'Fire Equipment / Missing', 'Fire Equipment / Misuse', 'Fire Equipment / Other', 'Fire Equipment / Repair Required',
  'Fire Equipment / Sprinkler System', 'Fire Equipment / Unsuitable Location', 'Fire Rescue', 'Found / Child', 'Found / Keys',
  'Found / Person', 'Found / Property', 'Found / Senior', 'Found / Weapons', 'FYI', 'Gate Arm Collision', 'General / Access Denied',
  'General / Assist', 'General / Authorized Entry', 'General / Authorized Property Removal', 'General / Complaint',
  'General / Contractor Supervision', 'General / Fire Watch', 'General / Garbage', 'General / Management Delivery',
  'General / Move In / Out - Authorized', 'General / Move In / Out - Unauthorized', 'General / Other',
  'General / Patrol (Special Request)', 'General / Security Suggestion', 'General / Suspect Operating Business',
  'General / Unauthorized Property Removal', 'General / Unauthorized Sales Unit', 'General / Violation of Staff / Complex Rules',
  'General / Violation of Tenant / Owner', 'Hazards / Fire', 'Hazards / Health', 'Hazards / Other', 'Hazards / Safety',
  'ID Violation', 'Lost / Child', 'Lost / Keys', 'Lost / Person', 'Lost / Property', 'Lost / Senior', 'Maintenance / Doors',
  'Maintenance / Flooding', 'Maintenance / Floods', 'Maintenance / Heating / Air Conditioning', 'Maintenance / Leaks',
  'Maintenance / Lighting Request', 'Maintenance / Lights', 'Maintenance / Locks / Keys', 'Maintenance / Other',
  'Maintenance / Plumbing', 'Maintenance / Radios', 'Maintenance / Windows', 'Motor Vehicle / Abandoned',
  'Motor Vehicle / Break In - Damage', 'Motor Vehicle / Dangerous Operation', 'Motor Vehicle / Other', 'Motor Vehicle / Parking',
  'Motor Vehicle / Suspicious', 'Motor Vehicle / Tagged', 'Motor Vehicle / Theft - From a Motor Vehicle',
  'Motor Vehicle / Theft - Of a Motor Vehicle', 'Motor Vehicle / Towed', 'Motor Vehicle / Unauthorized', 'Motor Vehicle / Vandalism',
  'Open Vehicle Door or Trunk', 'Parking Violation', 'PBFR', 'PBSO', 'Piggy Back', 'Pod Delivery', 'Property Damage',
  'Resident Locked Out', 'RV on Property', 'Suspicious Activity', 'Suspicious Person', 'Theft / Arrest', 'Theft / Attempted',
  'Theft / Fraud', 'Theft / Other', 'Theft / Over $5,000', 'Theft / Possible', 'Theft / Robbery', 'Theft / Under $5,000',
  'Trash Removed', 'Trespass / Arrest', 'Trespass / Caution Issued', 'Trespass / Information For Charge',
  'Trespass / Trespasser on Site', 'Unauthorized Sign Removed', 'Unit Break In', 'Unsecure / Cash',
  'Unsecure / Computer Equipment', 'Unsecure / Confidential Information', 'Unsecure / Display', 'Unsecure / Door',
  'Unsecure / Gate', 'Unsecure / Other', 'Unsecure / Roof Door / Hatch', 'Unsecure / Vehicle', 'Unsecure / Window',
  'Vehicle Escort', 'Welfare Check'
];

type F = TemplateInput['fields'][number];
const f = (id: string, type: F['type'], label: string, extra: Partial<F> = {}): F => ({ id, type, label, required: false, ...extra });

export const STARTER_TEMPLATES: (TemplateInput & { key: string })[] = [
  {
    key: 'starter-incident', siteId: null, name: 'Incident Report', type: 'Incident', order: 1, defaultPriority: 'High',
    clientVisibleByDefault: true, emailOnSubmit: true, managersOnly: false, active: true,
    description: 'Use for any incident: trespassing, theft, injuries, police / fire / EMS response.',
    fields: [
      f('type', 'select', 'Incident type', { required: true, options: INCIDENT_TYPES }),
      f('other', 'text', 'Other (describe if type is Other)'),
      f('when', 'datetime', 'Date / time of incident', { required: true }),
      f('location', 'text', 'Location on property', { required: true }),
      f('police', 'checkbox', 'Police Involved'),
      f('caseNo', 'text', 'Police case #'),
      f('pbfr', 'checkbox', 'PBFR Involved'),
      f('amr', 'checkbox', 'AMR Involved'),
      f('fire', 'checkbox', 'Fire Involved'),
      f('ems', 'checkbox', 'EMS Involved'),
      f('arrest', 'checkbox', 'Arrest Made'),
      f('persons', 'textarea', 'Persons / vehicles involved'),
      f('narrative', 'textarea', 'Narrative', { required: true }),
      f('live', 'livephoto', 'Live Photos', { maxPhotos: 4 }),
      f('gallery', 'galleryphoto', 'Gallery Photos', { maxPhotos: 3 }),
      f('sig', 'signature', "Officer's Signature", { required: true })
    ]
  },
  {
    key: 'starter-dar', siteId: null, name: 'Daily Activity Report', type: 'Daily Activity', order: 2, defaultPriority: 'Normal',
    clientVisibleByDefault: true, emailOnSubmit: false, managersOnly: false, active: true,
    description: 'End-of-shift summary of everything that happened on your shift.',
    fields: [
      f('shift', 'select', 'Shift', { required: true, options: ['Day', 'Swing', 'Night'] }),
      f('narrative', 'textarea', 'Shift narrative', { required: true }),
      f('live', 'livephoto', 'Live Photos', { maxPhotos: 2 }),
      f('sig', 'signature', "Officer's Signature")
    ]
  },
  {
    key: 'starter-maint', siteId: null, name: 'Maintenance Report', type: 'Maintenance', order: 3, defaultPriority: 'Normal',
    clientVisibleByDefault: true, emailOnSubmit: false, managersOnly: false, active: true,
    description: 'All maintenance issues are to be reported using this form.',
    fields: [
      f('issue', 'select', 'Issue type', { required: true, options: ['Lighting', 'Gate / Arm Bar', 'Door / Lock', 'Fence', 'Pool / Amenity', 'Camera', 'Water Leak', 'Trash / Debris', 'Other'] }),
      f('location', 'text', 'Location', { required: true }),
      f('urgent', 'yesno', 'Safety hazard / urgent?'),
      f('narrative', 'textarea', 'Describe the problem', { required: true }),
      f('live', 'livephoto', 'Live Photos', { maxPhotos: 4 })
    ]
  },
  {
    key: 'starter-parking', siteId: null, name: 'Parking Violation', type: 'Parking Violation', order: 4, defaultPriority: 'Normal',
    clientVisibleByDefault: true, emailOnSubmit: false, managersOnly: false, active: true,
    description: 'Vehicles parked in violation of community rules.',
    fields: [
      f('plate', 'text', 'Plate #', { required: true }),
      f('state', 'text', 'State'),
      f('vehicle', 'text', 'Make / model / color'),
      f('violation', 'select', 'Violation', { required: true, options: ['No permit / pass', 'Fire lane', 'Handicap', 'Reserved space', 'Grass / sidewalk', 'Overnight without pass', 'Commercial vehicle', 'Other'] }),
      f('location', 'text', 'Location', { required: true }),
      f('warning', 'yesno', 'Warning sticker issued?'),
      f('tow', 'yesno', 'Tow requested?'),
      f('narrative', 'textarea', 'Notes'),
      f('live', 'livephoto', 'Live Photos', { maxPhotos: 4 })
    ]
  },
  {
    key: 'starter-truck', siteId: null, name: 'Truck Violations', type: 'Truck Violation', order: 5, defaultPriority: 'Normal',
    clientVisibleByDefault: true, emailOnSubmit: false, managersOnly: false, active: true,
    description: 'Commercial trucks / trailers in violation.',
    fields: [
      f('company', 'text', 'Company name on truck'),
      f('plate', 'text', 'Plate #', { required: true }),
      f('violation', 'select', 'Violation', { options: ['Parked overnight', 'Blocking road / driveway', 'Restricted area', 'Damage caused', 'Other'] }),
      f('location', 'text', 'Location', { required: true }),
      f('narrative', 'textarea', 'Notes'),
      f('live', 'livephoto', 'Live Photos', { maxPhotos: 4 })
    ]
  },
  {
    key: 'starter-inventory', siteId: null, name: 'Inventory Report', type: 'Inventory', order: 6, defaultPriority: 'Low',
    clientVisibleByDefault: false, emailOnSubmit: false, managersOnly: false, active: true,
    description: 'Make sure all equipment in the gate house is accounted for.',
    fields: [
      f('radio', 'checkbox', 'Radio(s) present & charged'),
      f('keys', 'checkbox', 'Keys / key box complete'),
      f('flash', 'checkbox', 'Flashlight'),
      f('firstaid', 'checkbox', 'First aid kit'),
      f('remote', 'checkbox', 'Gate remote / access cards'),
      f('log', 'checkbox', 'Log book'),
      f('phone', 'checkbox', 'Post phone & charger'),
      f('missing', 'textarea', 'Missing or damaged items'),
      f('sig', 'signature', "Officer's Signature", { required: true })
    ]
  },
  {
    key: 'starter-mgr', siteId: null, name: 'Manager Inspection', type: 'Inspection', order: 7, defaultPriority: 'Normal',
    clientVisibleByDefault: false, emailOnSubmit: false, managersOnly: true, active: true,
    description: 'Site visit: check officers are in uniform and alert, meet the property manager, address any issues.',
    fields: [
      f('onduty', 'text', 'Officers on duty'),
      f('uniform', 'yesno', 'All officers in uniform?', { required: true }),
      f('alert', 'yesno', 'Officers alert and at post?', { required: true }),
      f('met', 'yesno', 'Met with property manager?'),
      f('notes', 'textarea', 'Issues found / actions taken', { required: true }),
      f('live', 'livephoto', 'Live Photos', { maxPhotos: 4 }),
      f('sig', 'signature', 'Inspector Signature', { required: true })
    ]
  },
  {
    key: 'starter-uniform', siteId: null, name: 'Uniform Inspection', type: 'Inspection', order: 8, defaultPriority: 'Low',
    clientVisibleByDefault: false, emailOnSubmit: false, managersOnly: true, active: true,
    description: 'Inspect incoming officers: uniform, grooming, license and ID.',
    fields: [
      f('officer', 'text', 'Officer inspected', { required: true }),
      f('u', 'yesno', 'Uniform policy followed?', { required: true }),
      f('g', 'yesno', 'Grooming policy followed?', { required: true }),
      f('lic', 'yesno', 'Security license valid & on person?', { required: true }),
      f('id', 'yesno', 'ID checked?', { required: true }),
      f('notes', 'textarea', 'Notes'),
      f('sig', 'signature', 'Inspector Signature')
    ]
  }
];

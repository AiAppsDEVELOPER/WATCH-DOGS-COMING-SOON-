// Apex Watch Dogs v2 — Cloud Functions entry point.
// Copyright (c) 2026 Eddy Alvarado. All rights reserved.
import { setGlobalOptions } from 'firebase-functions/v2';
import { REGION } from './lib/admin.js';

setGlobalOptions({ region: REGION, maxInstances: 10 });

// callable (the app calls these)
export { pinSignIn } from './handlers/auth.js';
export { createUser, updateUser, deactivateUser, setPin, inviteClient, registerPushToken } from './handlers/users.js';
export { startRun, finishRun, cancelRun, decodeSunTag } from './handlers/patrol.js';
export { amendReport, setClientVisible, emailReport, exportReportPdf, publishTemplate } from './handlers/reports.js';
export { cancelAlert, resolveAlert } from './handlers/alerts.js';

// background
export { processInbox } from './triggers/inbox.js';
export { processLocation } from './triggers/locations.js';
export { sendMail } from './triggers/mail.js';
export { everyFiveMinutes } from './scheduled/everyFiveMinutes.js';
export { nightly } from './scheduled/nightly.js';

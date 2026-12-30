// Each GPS point: mark on/off property, and alert supervisors when an officer has been off property too long.
import { isInsideGeofence, LIMITS, paths, type LocationDoc, type SiteDoc } from '@awd/shared';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { db, FieldValue, REGION } from '../lib/admin.js';
import { managersOf, pushTo } from '../lib/push.js';

export const processLocation = onDocumentCreated(
  { document: 'companies/{cid}/sites/{sid}/locations/{id}', region: REGION },
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const { cid, sid } = event.params as { cid: string; sid: string };
    const p = snap.data() as LocationDoc;
    const site = (await db.doc(paths.site(cid, sid)).get()).data() as SiteDoc | undefined;
    if (!site?.geofence) return;

    const usable = p.acc <= LIMITS.gpsMaxUsefulAccuracyM;
    if (!usable) return; // too weak to judge; keep the point but don't mark it
    const onProperty = isInsideGeofence(p, site.geofence, p.acc);
    await snap.ref.update({ onProperty });
    if (onProperty || !site.tracking?.on) return;

    // off property: how long? look back over this officer's recent points
    const offMin = site.tracking.offAlertMin ?? 5;
    const since = Date.now() - (offMin + 30) * 60_000;
    const recent = await db
      .collection(paths.siteSub(cid, sid, 'locations'))
      .where('officerId', '==', p.officerId)
      .where('serverAt', '>=', new Date(since))
      .orderBy('serverAt', 'desc')
      .limit(50)
      .get();
    // find when the current stretch off property began
    let offSinceMs = Date.now();
    for (const d of recent.docs) {
      const on = d.get('onProperty');
      if (on === true) break;
      if (on === false || d.id === snap.id) offSinceMs = (d.get('serverAt')?.toMillis?.() as number | undefined) ?? offSinceMs;
    }
    if (Date.now() - offSinceMs < offMin * 60_000) return;

    // one alert per officer per stretch (id tied to when the stretch began)
    const alertRef = db.doc(paths.siteDoc(cid, sid, 'alerts', `off_${p.officerId}_${Math.floor(offSinceMs / 60_000)}`));
    try {
      await alertRef.create({
        siteId: sid,
        kind: 'off_property',
        status: 'open',
        officerId: p.officerId,
        officerName: p.officerName,
        deviceAt: p.deviceAt,
        serverAt: FieldValue.serverTimestamp(),
        lat: p.lat,
        lng: p.lng,
        acc: p.acc,
        note: `Off property for ${offMin}+ minutes`
      });
    } catch {
      return; // already alerted for this stretch
    }
    const mgrs = await managersOf(cid, sid);
    await pushTo(cid, mgrs, {
      title: `Officer off property · ${site.name}`,
      body: `${p.officerName} has been off the property for ${offMin}+ minutes.`,
      data: { type: 'alert', siteId: sid, alertId: alertRef.id }
    }).catch((e) => console.error('push failed', e));
  }
);

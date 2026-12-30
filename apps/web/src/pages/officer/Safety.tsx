// Panic button (hold 2 seconds, then 10 seconds to cancel) and Watch Mode check-ins.
// The "Call 911" button is always on screen: panic alerts help, but never replace calling 911.
import { LIMITS } from '@awd/shared';
import { useEffect, useRef, useState } from 'react';
import { Button, PageTitle, Panel, cx, useToast } from '../../components/ui';
import { call, errorText } from '../../lib/api';
import { buzz, getFix } from '../../lib/device';
import { sendToInbox } from '../../lib/inbox';
import { useWork } from '../../lib/session';
import { checkIn, startWatch, stopWatch, useWatch, WATCH_GRACE_MS } from '../../lib/watch';

const HOLD_MS = 2000;

export function Panic() {
  const { cid, siteId, user } = useWork();
  const toast = useToast();
  const [holding, setHolding] = useState(false);
  const [sent, setSent] = useState<{ id: string; at: number } | null>(null);
  const [now, setNow] = useState(Date.now());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!sent) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [sent]);

  const fire = async () => {
    setHolding(false);
    await buzz(true);
    const gps = await getFix(4000);
    const { id } = sendToInbox(cid, user.uid, 'alert', siteId!, { kind: 'panic', deviceAt: Date.now(), ...(gps ? { gps } : {}) });
    setSent({ id, at: Date.now() });
  };
  const down = () => {
    setHolding(true);
    timer.current = setTimeout(() => void fire(), HOLD_MS);
  };
  const up = () => {
    setHolding(false);
    if (timer.current) clearTimeout(timer.current);
  };
  const cancel = async () => {
    try {
      await call('cancelAlert', { siteId: siteId!, alertId: sent!.id });
      setSent(null);
      toast('Alert cancelled', 'ok');
    } catch (e) {
      toast(errorText(e), 'bad');
    }
  };

  const left = sent ? Math.max(0, LIMITS.panicCancelSeconds - Math.floor((now - sent.at) / 1000)) : 0;

  return (
    <div className="space-y-6">
      <PageTitle back="/">Panic</PageTitle>
      <a href="tel:911" className="btn-danger w-full py-4 text-lg">
        ☎ Call 911
      </a>
      {sent ? (
        <Panel className="border-apex text-center">
          <p className="hud-title text-xl text-apex-light">Alert sent</p>
          <p className="mt-2 text-sm">{navigator.onLine ? 'Your supervisors are being notified with your location.' : 'No signal: the alert sends the moment you have service. Call 911 if you can.'}</p>
          {left > 0 && (
            <Button variant="ghost" className="mt-4" onClick={() => void cancel()}>
              Pressed by mistake — cancel ({left})
            </Button>
          )}
        </Panel>
      ) : (
        <div className="flex flex-col items-center gap-3">
          <button
            type="button"
            onPointerDown={down}
            onPointerUp={up}
            onPointerLeave={up}
            onContextMenu={(e) => e.preventDefault()}
            className={cx('relative flex h-56 w-56 select-none items-center justify-center rounded-full border-8 font-hud text-2xl font-bold uppercase tracking-widest text-white transition', holding ? 'scale-95 border-apex-light bg-apex' : 'border-apex bg-apex-dark')}
          >
            {holding && <span className="pulse-ring absolute inset-0 rounded-full border-8 border-apex-light" />}
            Hold
          </button>
          <p className="text-center text-sm text-silver-dim">Press and hold for 2 seconds to alert your supervisors with your GPS location.</p>
        </div>
      )}
    </div>
  );
}

/** Lives in the app shell: asks "Are you OK?" at each interval and alerts if nobody answers. */
export function WatchRunner() {
  const { cid, siteId, user } = useWork();
  const w = useWatch();
  const [asking, setAsking] = useState(false);
  const [now, setNow] = useState(Date.now());
  const alerted = useRef(0);

  useEffect(() => {
    if (!w.on) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [w.on]);

  useEffect(() => {
    if (!w.on || !siteId) return;
    if (now >= w.nextAt && !asking) {
      setAsking(true);
      void buzz(true);
    }
    if (now >= w.nextAt + WATCH_GRACE_MS && alerted.current !== w.nextAt) {
      alerted.current = w.nextAt;
      void getFix(4000).then((gps) =>
        sendToInbox(cid, user.uid, 'alert', siteId, { kind: 'watch_mode', deviceAt: Date.now(), note: `No check-in after ${w.everyMin} min`, ...(gps ? { gps } : {}) })
      );
    }
  }, [now, w, asking, cid, siteId, user.uid]);

  if (!w.on || !asking) return null;
  const late = now >= w.nextAt + WATCH_GRACE_MS;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-6">
      <div className="hud-panel w-full max-w-sm border-apex p-6 text-center">
        <p className="hud-title text-2xl">Are you OK?</p>
        <p className="mt-2 text-sm text-slate-300">{late ? 'Your supervisors were alerted. Check in to let them know you are safe.' : 'Tap to check in, or your supervisors will be alerted.'}</p>
        <Button
          className="mt-5 w-full py-4 text-lg"
          onClick={() => {
            checkIn();
            setAsking(false);
          }}
        >
          I'm OK
        </Button>
        <a href="tel:911" className="btn-danger mt-3 w-full">
          Call 911
        </a>
      </div>
    </div>
  );
}

export function Watch() {
  const w = useWatch();
  const [every, setEvery] = useState(w.everyMin);
  const mins = Math.max(0, Math.round((w.nextAt - Date.now()) / 60_000));
  return (
    <div className="space-y-4">
      <PageTitle back="/" sub="For lone patrols: the phone checks on you, and alerts your supervisors if you don't answer within 2 minutes.">
        Watch mode
      </PageTitle>
      <Panel>
        {w.on ? (
          <div className="space-y-4 text-center">
            <p className="hud-title text-xl text-ok">Watch mode is on</p>
            <p className="text-sm">
              Every {w.everyMin} min · next check-in in about {mins} min
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" onClick={() => checkIn()}>
                Check in now
              </Button>
              <Button variant="danger" onClick={() => stopWatch()}>
                Turn off
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="hud-label">Check on me every</p>
            <div className="grid grid-cols-4 gap-2">
              {[10, 15, 30, 60].map((m) => (
                <button key={m} type="button" onClick={() => setEvery(m)} className={every === m ? 'btn-primary px-1' : 'btn-ghost px-1'}>
                  {m} min
                </button>
              ))}
            </div>
            <Button className="w-full" onClick={() => startWatch(every)}>
              Turn on
            </Button>
            <p className="text-xs text-silver-dim">Keep the app open on screen. Phones pause apps in the background, so check-ins only work while it's open.</p>
          </div>
        )}
      </Panel>
    </div>
  );
}

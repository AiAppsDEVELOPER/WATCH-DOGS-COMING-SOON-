// Settings: who's signed in, sync status, NFC test, sign out.
import { useEffect, useState } from 'react';
import { Badge, Button, PageTitle, Panel, useToast } from '../components/ui';
import { useOnline } from '../lib/data';
import { flushPhotos, pendingPhotoCount } from '../lib/photos';
import { nfcHelpText, nfcSupport, scanOnce } from '../lib/nfc';
import { isNative, platform } from '../lib/platform';
import { useWork } from '../lib/session';

export function Settings() {
  const { profile, claims, signOut } = useWork();
  const toast = useToast();
  const online = useOnline();
  const [waiting, setWaiting] = useState(0);
  const [test, setTest] = useState('');

  useEffect(() => {
    void pendingPhotoCount().then(setWaiting);
  }, []);

  const tryNfc = async () => {
    setTest('Waiting for a tag…');
    try {
      const t = await scanOnce(setTest).promise;
      setTest(`Read tag ${t.tagUid}${t.sun ? ' (secure tag)' : ''}`);
    } catch (e) {
      setTest((e as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      <PageTitle>Settings</PageTitle>
      <Panel title="Signed in">
        <p className="font-semibold">{profile?.name}</p>
        <p className="text-sm text-silver-dim">
          {claims.role}
          {profile?.employeeId ? ` · Employee ID ${profile.employeeId}` : ''}
          {profile?.email ? ` · ${profile.email}` : ''}
        </p>
        <Button variant="ghost" className="mt-3" onClick={() => void signOut()}>
          Sign out
        </Button>
      </Panel>
      <Panel title="Sync">
        <div className="flex items-center justify-between">
          <span>{online ? 'Online' : 'No signal — everything is saved on this phone'}</span>
          <Badge tone={online ? 'green' : 'amber'}>{online ? 'Online' : 'Offline'}</Badge>
        </div>
        <div className="mt-2 flex items-center justify-between">
          <span>Photos waiting to upload</span>
          <span className="font-hud font-bold">{waiting}</span>
        </div>
        <Button
          variant="ghost"
          className="mt-3"
          onClick={async () => {
            await flushPhotos();
            setWaiting(await pendingPhotoCount());
            toast('Sync checked', 'ok');
          }}
        >
          Send now
        </Button>
      </Panel>
      <Panel title="NFC">
        <p className="text-sm">{nfcHelpText()}</p>
        <p className="mt-1 text-xs text-silver-dim">
          Reader: {nfcSupport()} · {isNative() ? `${platform()} app` : 'browser'}
        </p>
        {nfcSupport() !== 'none' && (
          <Button variant="ghost" className="mt-3" onClick={() => void tryNfc()}>
            Test a tag
          </Button>
        )}
        {test && <p className="mt-2 text-sm text-silver">{test}</p>}
      </Panel>
      <p className="text-center text-xs text-silver-dim">Apex Watch Dogs v2 · © 2026 Eddy Alvarado</p>
    </div>
  );
}

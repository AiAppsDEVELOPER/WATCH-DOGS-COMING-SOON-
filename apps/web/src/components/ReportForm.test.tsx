import { STARTER_TEMPLATES, type TemplateDoc } from '@awd/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportForm } from './ReportForm';
import { ToastProvider } from './ui';

const sendToInbox = vi.fn(() => ({ id: 'rp_x', delivered: Promise.resolve() }));
vi.mock('../lib/inbox', () => ({ sendToInbox: (...a: unknown[]) => sendToInbox(...(a as [])) }));
vi.mock('../lib/photos', () => ({ queuePhoto: vi.fn(), shrinkImage: vi.fn() }));
vi.mock('../lib/device', () => ({ getFix: vi.fn(async () => ({ lat: 26.64, lng: -80.2, acc: 8, atMs: Date.now() })) }));
vi.mock('../lib/session', () => ({ useWork: () => ({ cid: 'apex', siteId: 'hw', user: { uid: 'off1' } }) }));

const dar = STARTER_TEMPLATES.find((t) => t.key === 'starter-dar')!;
const template = { ...dar, version: 3 } as unknown as TemplateDoc;

const renderForm = (onSent = vi.fn()) =>
  render(
    <ToastProvider>
      <ReportForm templateId="tpl_dar" template={template} onSent={onSent} />
    </ToastProvider>
  );

describe('ReportForm (Daily Activity Report)', () => {
  beforeEach(() => sendToInbox.mockClear());
  afterEach(() => cleanup());

  it('blocks submit until required fields are filled', async () => {
    renderForm();
    fireEvent.click(screen.getByText('Submit report'));
    await waitFor(() => expect(screen.getByText('Fill in the highlighted fields.')).toBeTruthy());
    expect(sendToInbox).not.toHaveBeenCalled();
  });

  it('sends a valid report through the inbox with the template version and GPS', async () => {
    const onSent = vi.fn();
    const { container } = renderForm(onSent);
    fireEvent.change(container.querySelector('select')!, { target: { value: 'Night' } });
    fireEvent.change(container.querySelector('textarea')!, { target: { value: 'Quiet night. All patrols done.' } });
    fireEvent.click(screen.getByText('Submit report'));
    await waitFor(() => expect(sendToInbox).toHaveBeenCalledTimes(1));
    const [cid, uid, kind, siteId, payload] = sendToInbox.mock.calls[0] as unknown as [string, string, string, string, Record<string, unknown>];
    expect([cid, uid, kind, siteId]).toEqual(['apex', 'off1', 'report', 'hw']);
    expect(payload).toMatchObject({
      templateId: 'tpl_dar',
      templateVersion: 3,
      title: 'Daily Activity Report',
      priority: 'Normal',
      values: { shift: 'Night', narrative: 'Quiet night. All patrols done.' }
    });
    expect(payload.gps).toBeTruthy();
    expect(onSent).toHaveBeenCalled();
  });
});

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import QrScanInput from '../components/QrScanInput';
import FrontCameraConfirm from '../components/FrontCameraConfirm';
import { checkInAttendance, checkOutAttendance } from '../lib/attendanceApi';
import { parseAttendanceQrValue, parseCheckoutQrValue } from '../lib/qrScan';

const AttendanceCheckIn: React.FC = () => {
  const { t } = useTranslation();
  const [checkInValue, setCheckInValue] = useState('');
  const [checkOutValue, setCheckOutValue] = useState('');
  const [pending, setPending] = useState<{ kind: 'in' | 'out'; qrValue: string } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const startCheckIn = (rawValue: string) => {
    if (!parseAttendanceQrValue(rawValue)) {
      setError(t('attendance.invalidQr'));
      setMessage(null);
      return;
    }
    setError(null);
    setMessage(null);
    setPending({ kind: 'in', qrValue: rawValue });
  };

  const startCheckOut = (rawValue: string) => {
    if (!parseCheckoutQrValue(rawValue)) {
      setError(t('attendance.invalidCheckoutQr'));
      setMessage(null);
      return;
    }
    setError(null);
    setMessage(null);
    setPending({ kind: 'out', qrValue: rawValue });
  };

  const confirmPhoto = async (photo: string) => {
    if (!pending) return;
    const timeLabel = (value: string) =>
      new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    if (pending.kind === 'in') {
      const result = await checkInAttendance(pending.qrValue, photo);
      setMessage(
        result.alreadyCheckedIn
          ? t('attendance.alreadyCheckedIn', {
              branch: result.record.branchName,
              time: timeLabel(result.record.checkedInAt),
            })
          : t('attendance.checkInSuccess', {
              branch: result.record.branchName,
              time: timeLabel(result.record.checkedInAt),
            })
      );
      setCheckInValue('');
    } else {
      const result = await checkOutAttendance(pending.qrValue, photo);
      setMessage(
        result.alreadyCheckedOut
          ? t('attendance.alreadyCheckedOut', { branch: result.record.branchName })
          : t('attendance.checkOutSuccess', {
              branch: result.record.branchName,
              time: timeLabel(result.record.checkedOutAt || new Date().toISOString()),
            })
      );
      setCheckOutValue('');
    }
    setPending(null);
  };

  return (
    <div className="mx-auto max-w-lg space-y-6 p-4 md:p-6">
      <div>
        <h1 className="text-3xl font-bold text-black">{t('attendance.checkInTitle')}</h1>
        <p className="mt-1 text-sm text-gray-600">{t('attendance.checkInSubtitle')}</p>
      </div>

      <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
        <p className="text-sm text-gray-700">{t('attendance.checkInSteps')}</p>
        <div className="mt-6">
          <QrScanInput
            value={checkInValue}
            onChange={setCheckInValue}
            onScan={(value) => startCheckIn(value)}
            placeholder={t('attendance.scanPlaceholder')}
            disabled={Boolean(pending)}
          />
        </div>
      </div>

      <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
        <h2 className="text-xl font-semibold text-black">{t('attendance.checkOutTitle')}</h2>
        <p className="mt-1 text-sm text-gray-600">{t('attendance.checkOutSteps')}</p>
        <div className="mt-6">
          <QrScanInput
            value={checkOutValue}
            onChange={setCheckOutValue}
            onScan={(value) => startCheckOut(value)}
            placeholder={t('attendance.checkoutPlaceholder')}
            disabled={Boolean(pending)}
          />
        </div>
      </div>

      {pending ? (
        <FrontCameraConfirm onConfirm={confirmPhoto} onCancel={() => setPending(null)} />
      ) : null}

      {message && (
        <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          {message}
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}
    </div>
  );
};

export default AttendanceCheckIn;

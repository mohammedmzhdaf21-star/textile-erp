import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fetchAttendanceRecords, type AttendanceRecord } from '../lib/attendanceApi';
import { useShopLive } from '../lib/shopLive';

const AttendancePhotos: React.FC = () => {
  const { t } = useTranslation();
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError(null);
    try {
      setRecords(await fetchAttendanceRecords());
    } catch (loadError: unknown) {
      setError(loadError instanceof Error ? loadError.message : t('attendance.loadFailed'));
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useShopLive(() => {
    void loadData(true);
  });

  const formatDateTime = (value: string) =>
    new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 md:p-6">
      <div>
        <h1 className="text-3xl font-bold text-black">{t('attendance.photosTitle')}</h1>
        <p className="mt-1 text-sm text-gray-600">{t('attendance.photosSubtitle')}</p>
      </div>

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      ) : null}

      {loading ? <p className="text-sm text-gray-500">{t('common.loading')}</p> : null}

      {!loading && records.length === 0 ? (
        <p className="text-sm text-gray-500">{t('attendance.noPhotos')}</p>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {records.map((record) => (
            <li key={record.id} className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
              <p className="font-medium text-gray-900">{record.employeeName}</p>
              <p className="text-sm text-gray-700">{record.branchName}</p>
              <p className="mt-1 text-sm text-gray-600">
                {t('attendance.checkedInAt', { time: formatDateTime(record.checkedInAt) })}
              </p>
              {record.checkInPhoto ? (
                <img
                  src={record.checkInPhoto}
                  alt=""
                  className="mt-3 max-h-72 w-full rounded-lg object-cover"
                />
              ) : (
                <p className="mt-3 text-sm text-gray-500">{t('attendance.photoMissing')}</p>
              )}
              {record.checkedOutAt ? (
                <>
                  <p className="mt-3 text-sm text-gray-600">
                    {t('attendance.checkedOutAt', { time: formatDateTime(record.checkedOutAt) })}
                  </p>
                  {record.checkOutPhoto ? (
                    <img
                      src={record.checkOutPhoto}
                      alt=""
                      className="mt-3 max-h-72 w-full rounded-lg object-cover"
                    />
                  ) : null}
                </>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default AttendancePhotos;

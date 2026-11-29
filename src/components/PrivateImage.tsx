import React, { useEffect, useState } from 'react';
import { ImageOff, Lock } from 'lucide-react';
import { fetchPrivateMediaUrl } from '../lib/imageUtils';

interface PrivateImageProps {
  hotelId: string;
  mediaId?: string;
  accessToken?: string;
  staticSamplePath?: string;
  alt: string;
  className?: string;
  restricted?: boolean;
}

export const PrivateImage: React.FC<PrivateImageProps> = ({
  hotelId,
  mediaId,
  accessToken,
  staticSamplePath,
  alt,
  className = 'w-full h-48 object-cover rounded-xl',
  restricted = false,
}) => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    setObjectUrl(null);
    setError(false);
    if (restricted) return;

    if (staticSamplePath && !(mediaId && accessToken)) {
      setObjectUrl(staticSamplePath);
      setError(false);
      return;
    }

    if (!mediaId || !accessToken) {
      setObjectUrl(null);
      return;
    }

    fetchPrivateMediaUrl(hotelId, mediaId, accessToken)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setObjectUrl(url);
        setError(false);
      })
      .catch(() => {
        if (active) setError(true);
      });

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [hotelId, mediaId, accessToken, staticSamplePath, restricted]);

  if (restricted) {
    return (
      <div className={`${className} bg-slate-100 border border-slate-200 flex flex-col items-center justify-center text-slate-500 p-4 text-center`}>
        <Lock className="w-6 h-6 mb-1.5 text-amber-700" />
        <span className="text-xs font-medium text-slate-700">Restricted Sensitive Record</span>
        <span className="text-[11px] text-slate-500 mt-0.5">Preview hidden for privacy</span>
      </div>
    );
  }

  if (error || !objectUrl) {
    return (
      <div className={`${className} bg-slate-100 border border-slate-200 flex flex-col items-center justify-center text-slate-400 p-4`}>
        <ImageOff className="w-6 h-6 mb-1" />
        <span className="text-xs text-slate-500">{error ? 'Photograph unavailable' : mediaId && accessToken ? 'Loading photograph…' : 'No photo attached'}</span>
      </div>
    );
  }

  return (
    <img
      src={objectUrl}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setError(true)}
      className={className}
    />
  );
};

import { useId } from "react";
import Image from "next/image";

/**
 * A face or initials. A deactivated account is greyed out, with a band round the foot of
 * the circle and "Deactivated" written along it; the text beside the face says so too,
 * as the face itself is decoration.
 */
export default function UserAvatar({ id, firstName, lastName = "", photoVersion, size = 40, deactivated = false }: {
  id: number; firstName: string; lastName?: string; photoVersion: string | null; size?: number; deactivated?: boolean;
}) {
  const arc = useId();
  const face = <span className={"user-avatar" + (deactivated ? " deactivated" : "")} style={{ width: size, height: size }} aria-hidden="true">
    {photoVersion ? <Image src={`/api/users/${id}/photo?v=${encodeURIComponent(photoVersion)}`} alt="" width={size} height={size} unoptimized /> : `${firstName.slice(0, 1)}${lastName.slice(0, 1)}`}
  </span>;
  if (!deactivated) return face;
  // In a 100×100 box: a thin ring all round, and a wide band along the lower arc (from 160° to 20°) carrying the text.
  return <span className="avatar-with-ribbon" style={{ width: size, height: size }} aria-hidden="true">
    {face}
    <svg className="avatar-ribbon" viewBox="0 0 100 100" width={size} height={size}>
      <circle cx="50" cy="50" r="48" className="avatar-ribbon-ring" />
      <path id={arc} d="M 9.6 64.7 A 43 43 0 0 0 90.4 64.7" className="avatar-ribbon-band" />
      <text className="avatar-ribbon-text"><textPath href={"#" + arc} startOffset="50%" textAnchor="middle" dominantBaseline="central">DEACTIVATED</textPath></text>
    </svg>
  </span>;
}

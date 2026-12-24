import { ROOM_ORDER, ROOMS, type RoomKey } from "../world/layout";

type Props = {
  onJump: (room: RoomKey) => void;
  onReset: () => void;
};

/** Every room, in the same order as the crew panel's rooms. */
const JUMPS = ROOM_ORDER.map((key) => ROOMS.find((r) => r.key === key) as (typeof ROOMS)[number]);

/** One button per room to fly the camera there, and one back to the whole ship. */
export default function RoomJumps({ onJump, onReset }: Props) {
  return (
    <div className="room-jumps" role="group" aria-label="Camera">
      {JUMPS.map((r) => (
        <button
          key={r.key}
          type="button"
          className="room-jump"
          style={{ ["--room" as string]: r.accent }}
          onClick={() => onJump(r.key)}
        >
          {r.name}
        </button>
      ))}
      <button type="button" className="room-jump room-reset" onClick={onReset}>
        Reset view
      </button>
    </div>
  );
}

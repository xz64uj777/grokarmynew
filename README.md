# Corps Command: Heavy Duty

A phone-first 3D engineering game. Command heavy engineering rigs on disaster-response jobs.

Play: https://xz64uj777.github.io/grokarmynew/

## Missions

- **Levee Breach:** Push rock into the gap, place barriers, and pump floodwater.
- **Forward Airfield:** Grade the dirt strip, lay runway matting, and light it.
- **Port Blackout:** Cut silt, collect all four orange-marked bridge sections, unload them at the green salvage barge, and deliver generators by helicopter. The bridge load stays attached until a valid unload. Power all three pads for full credit; two pads can earn partial credit at the deadline.
- **Interstate Collapse:** Break concrete, clear rubble, recover cars and shore the damaged pier.

- **Dam Failure:** Excavate a diversion channel, deliver three rock loads, grade the berm, and run the emergency pump before flood risk reaches its limit.
- **Mountain Pass Rescue:** Clear the slide, haul three debris loads to the disposal zone, and grade the stabilized slope.

Best mission medals and the six-mission career total are saved locally on the device. Water is a simplified gameplay simulation, not a fluid solver. Procedural equipment engine and hydraulic audio responds to controls; Sound: On/Off in the mission menu is saved locally. On mobile, sound starts after a touch. In Dam Failure and Mountain Pass Rescue, stop in the marked dump zone to raise, unload and lower the truck bed; loaded trucks travel more slowly. Use Cam to cycle views and drag/pinch to orbit/zoom.

## Garage

Preview the amphibious dredger, heavy-lift helicopter and dewatering pump.

## Dev (Node 22)

```bash
npm ci
npm run dev
npm run typecheck
npm test
npm run build
```

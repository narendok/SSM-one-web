// HR_HIRE_08, HR Automation §2. Equipment is a review list, never a grant of access.
const matrix: [string[], string, string, string][] = [
  [["EHW","RND"],"Enterprise workstation (Altium/ANSYS), DSO oscilloscope, digital multimeter, Miniware LCR meter, Nordic PPK2 power profiler, hot-air rework & soldering station","MANDATORY: ESD Lab Coat (Blue/White), ESD Wrist Strap, ESD Heel Grounder / ESD Footwear","Safety glasses (soldering/rework), fume extractor hood, heat-resistant silicone mat"],
  [["EMF"],"SMT Pick-and-Place line, stencil printer, 3D SPI, 10-zone reflow oven, THT wave solder, 3D AOI, X-Ray machine, conformal coating booth, barcode scanner","MANDATORY: Full-length ESD Smock/Coat, ESD Cap/Hairnet, Dual-wire ESD Wrist Strap, ESD Safety Shoes","Nitrile gloves (solder paste/IPA handling), chemical respirator mask (conformal coating), safety goggles"],
  [["EOL"],"Bed-of-Nails EOL test jigs, SWD/UART gang programmers, DC programmable power supplies, IP67 leak tester, calibrated torque drivers (PRD-ESD-001), Laser Marking Machine, optical QR scanner, precision weighing scale","MANDATORY (EOL-01–06): ESD Lab Coat, ESD Wrist Strap, ESD Footwear (EOL-07–08 post-enclosure: ESD Coat optional, ESD shoes retained)","Laser safety eyewear (OD6+ rated for laser enclosure maintenance), cut-resistant gloves (packaging/strapping)"],
  [["QA","TST"],"Environmental thermal chamber, vibration shaker, ISO 7637-2 surge generator, spectrum analyzer, CMM, digital calipers, NABL master calibrators","MANDATORY (Lab/Floor): ESD Lab Coat, ESD Wrist Strap, ESD Footwear","Thermal insulated gloves (chamber handling), ear protection (vibration testing), safety glasses"],
  [["MMF"],"Injection molding machines/molds, CNC/drilling presses, ultrasonic welder, automated wire stripping & crimping presses, crimp pull-force tester, harness continuity tester","NOT MANDATORY (ESD wristband used only if handling ESD-sensitive active sensor harnesses)","MANDATORY: Steel-toe safety shoes, impact-resistant safety goggles, anti-cut/abrasion work gloves, ear plugs"],
  [["FAC"],"125 kVA DG set, HT/LT panels, HVAC/AHU units, air compressors, clamp meters, thermal imaging camera, ESD surface resistance meter, E-Waste Room 9 scales","NOT MANDATORY (Wears ESD shoe covers inside cleanroom)","MANDATORY: Arc-flash insulated gloves & dielectric footwear (electrical), safety helmet, high-vis vest, chemical apron/mask (E-Waste Room 9)"],
  [["STR","DSP"],"Barcode/QR handheld terminals, FIFO storage racks, dry-cabinet MSL baking ovens, pallet jacks/forklifts, label printers, strapping machines","MANDATORY (Electronics Store 11/12): ESD Lab Coat & Wrist Strap at MSL dry-cabinet/kitting bench","Steel-toe safety shoes (warehouse/loading dock), heavy-duty handling gloves, back-support belt"],
  [["FW","SW","AI_DATA","SIT"],"High-RAM developer laptops/workstations, JTAG/ST-Link debuggers, logic analyzers, test mobile devices, server rack keys (SIT_IT_SRE)","NOT MANDATORY (Visitor ESD coat/strap issued at lab door when visiting EHW/EOL bench)","Ergonomic workstation setup; anti-static wrist strap for SIT_IT_SRE server hardware maintenance"],
  [["MECH_DES"],"CAD workstation (SolidWorks/Creo), SLA/FDM 3D printers, IPA wash & UV curing stations, digital vernier calipers","NOT MANDATORY","Nitrile gloves, organic vapor respirator & safety goggles during SLA resin & IPA post-processing"],
  [["SAL","PUR","FIN","HR","LEG","DOC_CTRL","PM"],"Standard enterprise laptop, dual-monitor dock, biometric/RFID access badge, encrypted VPN token","NOT MANDATORY (Visitor ESD coat & heel straps issued at EPA turnstile when escorting clients/auditors)","Standard office ergonomics"],
];

export function provisioningReview(code?: string | null) {
  const track = code?.trim().toUpperCase();
  const row = matrix.find(([codes]) => track && codes.includes(track));
  const guidance = row
    ? track + " · Equipment: " + row[1] + ". ESD: " + row[2] + ". PPE: " + row[3]
    : "Confirm the role and station with the department lead before selecting equipment and protective gear.";
  return [
    { title: "Review asset and PPE allocation", description: guidance +
      " Confirm applicability by role. Prepare HLPL-HR-AST-XXXX and record actual custody in HLPL-AST-REG-01." },
    { title: "Record supervised skill baseline", description:
      "Register TRAINEE_SUPERVISED in HLPL/F/HR/03. Independent station work requires practical certification by L1_LEAD and QA_LEAD." },
  ];
}

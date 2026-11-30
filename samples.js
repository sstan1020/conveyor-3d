// The two samples, made from parts: merging and sorting.
// Each is a line in the JSON format of a user's layout file (line_file.js), written straight into
// the page: the line and its program in SCL. The page reads it exactly like a user's JSON; it is not
// offered for download. The program was written for this sample. No screen code.

// ----- sorting: three entrances, one box at a time past the reader, which reads where it wants to go;
// ----- red turns off left, blue turns off right (the colour of the rails of their way), yellow goes on

const SORT_PROGRAM = `FUNCTION_BLOCK "FB_Sample_Sort"
{ S7_Optimized_Access := 'TRUE' }
VERSION : 2.0
//============================================================
// Sample: three entrances, sort by destination. One box at a time
// goes past the reader. 2 = left at D1, 3 = right at D2, else
// straight. A switch changes only when the next box is at its eye.
//============================================================
   VAR_INPUT
      I_Start : Bool;   // Start button
      I_Stop : Bool;   // Stop button
      I_B1 : Bool;   // Main entrance eye
      I_B2 : Bool;   // Entrance 2 eye
      I_B3 : Bool;   // Entrance 3 eye
      I_Rd1 : Bool;   // Box at reader
      I_Rd1_Id : DInt;   // Box number read
      I_Rd1_Dest : DInt;   // Destination read
      I_D1_At : Bool;   // Box before first parting
      I_D1_Count : DInt;   // Passed first parting
      I_D2_At : Bool;   // Box before second parting
      I_D2_Count : DInt;   // Passed second parting
   END_VAR

   VAR_OUTPUT
      O_M1_Run : Bool;   // Main entrance motor
      O_M2_Run : Bool;   // Merged belt motor
      O_M3_Run : Bool;   // Last belt motor
      O_M4_Run : Bool;   // Entrance 2 motor
      O_M5_Run : Bool;   // Entrance 3 motor
      O_M6_Run : Bool;   // Left way motor
      O_M7_Run : Bool;   // Right way motor
      O_M1_Speed : Real;   // Main entrance speed
      O_M2_Speed : Real;   // Merged belt speed
      O_M3_Speed : Real;   // Last belt speed
      O_M4_Speed : Real;   // Entrance 2 speed
      O_M5_Speed : Real;   // Entrance 3 speed
      O_M6_Speed : Real;   // Left way speed
      O_M7_Speed : Real;   // Right way speed
      O_D1 : Bool;   // First switch left
      O_D2 : Bool;   // Second switch right
      O_Lamp_Run : Bool;   // Run lamp
   END_VAR

   VAR
      Running : Bool := TRUE;   // Line is on
      Grant : Int;   // 0 free, 1..3 entrance
      Gone : Bool;   // Released box left eye
      Turn : Int := 1;   // Asked first next
      Left1 : F_TRIG;   // Box left B1
      Left2 : F_TRIG;   // Box left B2
      Left3 : F_TRIG;   // Box left B3
      Passed : F_TRIG;   // Box passed reader
      LastBox : DInt;   // Last box queued
      Queue1 : Array[0..15] of DInt;   // Boxes before D1
      Count1 : Int;   // Queue 1 length
      Queue2 : Array[0..15] of DInt;   // Boxes before D2
      Count2 : Int;   // Queue 2 length
      Passed1 : DInt;   // Handled at D1
      Passed2 : DInt;   // Handled at D2
      Arrive1 : R_TRIG;   // New box at D1
      Arrive2 : R_TRIG;   // New box at D2
   END_VAR

   VAR_TEMP
      Dest : DInt;   // Destination moving on
      i : Int;   // Loop index
      k : Int;   // Entrance asked
   END_VAR

   VAR CONSTANT
      C_Left : DInt := 2;   // Left destination
      C_Right : DInt := 3;   // Right destination
      C_Last : Int := 15;   // Last queue index
   END_VAR

BEGIN
	REGION Start and stop
	IF #I_Start THEN
	    #Running := TRUE;
	END_IF;
	IF #I_Stop THEN
	    #Running := FALSE;
	END_IF;
	END_REGION

	REGION Entrances: the released box left its eye, then passed the reader
	#Left1(CLK := #I_B1);
	#Left2(CLK := #I_B2);
	#Left3(CLK := #I_B3);
	#Passed(CLK := #I_Rd1);
	IF
	    ((#Grant = 1) AND #Left1.Q) OR
	    ((#Grant = 2) AND #Left2.Q) OR
	    ((#Grant = 3) AND #Left3.Q)
	THEN
	    #Gone := TRUE;
	END_IF;
	IF (#Grant <> 0) AND #Passed.Q THEN
	    #Grant := 0;
	    #Gone := FALSE;
	END_IF;
	FOR #i := 0 TO 2 DO
	    #k := ((#Turn - 1 + #i) MOD 3) + 1;
	    IF
	        (#Grant = 0) AND
	        (((#k = 1) AND #I_B1) OR
	        ((#k = 2) AND #I_B2) OR
	        ((#k = 3) AND #I_B3))
	    THEN
	        #Grant := #k;
	        #Turn := (#k MOD 3) + 1;
	    END_IF;
	END_FOR;
	END_REGION

	REGION Reader: a new box joins queue 1
	IF
	    #I_Rd1 AND
	    (#I_Rd1_Id <> #LastBox)
	THEN
	    #LastBox := #I_Rd1_Id;
	    IF #Count1 <= #C_Last THEN
	        #Queue1[#Count1] := #I_Rd1_Dest;
	        #Count1 += 1;
	    END_IF;
	END_IF;
	END_REGION

	REGION First parting: a box that did not turn off goes on to queue 2
	WHILE #Passed1 < #I_D1_Count DO
	    #Dest := #Queue1[0];
	    FOR #i := 0 TO #C_Last - 1 DO
	        #Queue1[#i] := #Queue1[#i + 1];
	    END_FOR;
	    #Queue1[#C_Last] := 0;
	    IF #Count1 > 0 THEN
	        #Count1 -= 1;
	    END_IF;
	    IF
	        (#Dest <> #C_Left) AND
	        (#Count2 <= #C_Last)
	    THEN
	        #Queue2[#Count2] := #Dest;
	        #Count2 += 1;
	    END_IF;
	    #Passed1 += 1;
	END_WHILE;
	END_REGION

	REGION Second parting
	WHILE #Passed2 < #I_D2_Count DO
	    FOR #i := 0 TO #C_Last - 1 DO
	        #Queue2[#i] := #Queue2[#i + 1];
	    END_FOR;
	    #Queue2[#C_Last] := 0;
	    IF #Count2 > 0 THEN
	        #Count2 -= 1;
	    END_IF;
	    #Passed2 += 1;
	END_WHILE;
	END_REGION

	REGION Switches: set for the box that arrives, kept until the next one arrives
	#Arrive1(CLK := #I_D1_At);
	#Arrive2(CLK := #I_D2_At);
	IF #Arrive1.Q THEN
	    #O_D1 := (#Count1 > 0) AND (#Queue1[0] = #C_Left);
	END_IF;
	IF #Arrive2.Q THEN
	    #O_D2 := (#Count2 > 0) AND (#Queue2[0] = #C_Right);
	END_IF;
	END_REGION

	REGION Motors: an entrance waits at its eye until it is its turn
	#O_M1_Run := #Running AND (NOT #I_B1 OR ((#Grant = 1) AND NOT #Gone));
	#O_M2_Run := #Running;
	#O_M3_Run := #Running;
	#O_M4_Run := #Running AND (NOT #I_B2 OR ((#Grant = 2) AND NOT #Gone));
	#O_M5_Run := #Running AND (NOT #I_B3 OR ((#Grant = 3) AND NOT #Gone));
	#O_M6_Run := #Running;
	#O_M7_Run := #Running;
	#O_M1_Speed := 0.6;
	#O_M2_Speed := 0.6;
	#O_M3_Speed := 0.6;
	#O_M4_Speed := 0.6;
	#O_M5_Speed := 0.6;
	#O_M6_Speed := 0.6;
	#O_M7_Speed := 0.6;
	#O_Lamp_Run := #Running;
	END_REGION
END_FUNCTION_BLOCK`;

export const SORT_FILE = {
  version: 1,
  name: 'sort',
  layout: {
    parts: [
      { type: 'straight', length: 2.4, speed: 0.6 },
      { type: 'straight', length: 6, speed: 0.6 },
      { type: 'straight', length: 5, speed: 0.6 },
    ],
    eyes: [{ part: 0, at: 1.6 }],
    readers: [{ part: 1, at: 3.4 }],
    // the entrances have grey rails: the red and blue rails mark the two ways off
    branches: [
      { part: 1, at: 1.5, angle: 45, side: 'left', length: 2.8, speed: 0.6, every: 9, gap: 1, rail: 'plain', eyes: [{ at: 1.25 }], dest: [3, 1, 2, 2, 1, 3], colour: ['blue', 'yellow', 'red', 'red', 'yellow', 'blue'] },
      { part: 1, at: 2.8, angle: 45, side: 'right', length: 2.8, speed: 0.6, every: 11, gap: 1, rail: 'plain', eyes: [{ at: 1.25 }], dest: [1, 3, 2, 3, 1, 2], colour: ['yellow', 'blue', 'red', 'blue', 'yellow', 'red'] },
    ],
    diverts: [
      { part: 1, at: 5, angle: 45, side: 'left', length: 2.6, speed: 0.6, end: 'exit', rail: 'red', eyes: [], readers: [] },
      { part: 2, at: 2.4, angle: 45, side: 'right', length: 2.6, speed: 0.6, end: 'exit', rail: 'blue', eyes: [], readers: [] },
    ],
    end: 'exit',
    // never two boxes touching: each is seen by itself at the eyes
    supply: { every: 7, gap: 1, dest: [2, 1, 3, 1, 2, 3], colour: ['red', 'yellow', 'blue', 'yellow', 'red', 'blue'] },
  },
  panel: [],
  program: SORT_PROGRAM.split('\n'),
};

// ----- merging: three infeeds, one box at a time goes into the merge, the infeeds take turns

const MERGE_PROGRAM = `FUNCTION_BLOCK "FB_Sample_Merge"
{ S7_Optimized_Access := 'TRUE' }
VERSION : 2.0
//============================================================
// Sample: three infeeds merge. One box at a time goes into the
// merge; the infeeds take turns, free again after B2. For each
// released box the program remembers how many belt pulses its
// front still has to B2: the memory frames on the belt.
//============================================================
   VAR_INPUT
      I_Start : Bool;   // Start button
      I_Stop : Bool;   // Stop button
      I_B1 : Bool;   // Main infeed eye
      I_B2 : Bool;   // Eye behind merge
      I_B3 : Bool;   // Branch 1 eye
      I_B4 : Bool;   // Branch 2 eye
      I_Enc2 : Bool;   // Merged belt encoder
   END_VAR

   VAR_OUTPUT
      O_M1_Run : Bool;   // Main infeed motor
      O_M2_Run : Bool;   // Merged belt motor
      O_M3_Run : Bool;   // Branch 1 motor
      O_M4_Run : Bool;   // Branch 2 motor
      O_M1_Speed : Real;   // Main infeed speed
      O_M2_Speed : Real;   // Merged belt speed
      O_M3_Speed : Real;   // Branch 1 speed
      O_M4_Speed : Real;   // Branch 2 speed
      O_Lamp_Run : Bool;   // Run lamp
   END_VAR

   VAR
      Running : Bool := TRUE;   // Line is on
      Grant : Int;   // 0 free, 1..3 infeed
      Gone : Bool;   // Released box left eye
      Turn : Int := 1;   // Asked first next
      Left1 : F_TRIG;   // Box left B1
      Left3 : F_TRIG;   // Box left B3
      Left4 : F_TRIG;   // Box left B4
      Passed : F_TRIG;   // Box passed B2
      Pulse : R_TRIG;   // Merged belt pulse
      FramePos : Array[0..3] of Int;   // Pulses to B2
      FrameFrom : Array[0..3] of Int;   // Infeed, 0 empty
   END_VAR

   VAR_TEMP
      i : Int;   // Loop index
      k : Int;   // Infeed asked
      NewGrant : Int;   // Infeed released now
      FrameNo : Int;   // Frame index
   END_VAR

   VAR CONSTANT
      C_Dist1 : Int := 84;   // Pulses B1 to B2
      C_Dist2 : Int := 75;   // Pulses B3 to B2
      C_Dist3 : Int := 49;   // Pulses B4 to B2
      C_Gone : Int := -38;   // Box left line
      C_Last : Int := 3;   // Last frame index
   END_VAR

BEGIN
	REGION Start and stop
	IF #I_Start THEN
	    #Running := TRUE;
	END_IF;
	IF #I_Stop THEN
	    #Running := FALSE;
	END_IF;
	END_REGION

	REGION Memory: each belt pulse brings every frame one place on
	#Pulse(CLK := #I_Enc2);
	IF #Pulse.Q THEN
	    FOR #FrameNo := 0 TO #C_Last DO
	        IF #FrameFrom[#FrameNo] <> 0 THEN
	            #FramePos[#FrameNo] -= 1;
	            IF #FramePos[#FrameNo] <= #C_Gone THEN
	                #FrameFrom[#FrameNo] := 0;
	                #FramePos[#FrameNo] := 0;
	            END_IF;
	        END_IF;
	    END_FOR;
	END_IF;
	END_REGION

	REGION The released box: left its eye, then passed the merge
	#Left1(CLK := #I_B1);
	#Left3(CLK := #I_B3);
	#Left4(CLK := #I_B4);
	#Passed(CLK := #I_B2);
	IF
	    ((#Grant = 1) AND #Left1.Q) OR
	    ((#Grant = 2) AND #Left3.Q) OR
	    ((#Grant = 3) AND #Left4.Q)
	THEN
	    #Gone := TRUE;
	END_IF;
	IF (#Grant <> 0) AND #Passed.Q THEN
	    #Grant := 0;
	    #Gone := FALSE;
	END_IF;
	END_REGION

	REGION Merge free: the next waiting infeed, in turn
	#NewGrant := 0;
	FOR #i := 0 TO 2 DO
	    #k := ((#Turn - 1 + #i) MOD 3) + 1;
	    IF
	        (#Grant = 0) AND
	        (((#k = 1) AND #I_B1) OR
	        ((#k = 2) AND #I_B3) OR
	        ((#k = 3) AND #I_B4))
	    THEN
	        #Grant := #k;
	        #NewGrant := #k;
	        #Turn := (#k MOD 3) + 1;
	    END_IF;
	END_FOR;
	END_REGION

	REGION Memory: the released box takes a free frame
	FOR #FrameNo := 0 TO #C_Last DO
	    IF
	        (#NewGrant <> 0) AND
	        (#FrameFrom[#FrameNo] = 0)
	    THEN
	        #FrameFrom[#FrameNo] := #NewGrant;
	        CASE #NewGrant OF
	            1:
	                #FramePos[#FrameNo] := #C_Dist1;
	            2:
	                #FramePos[#FrameNo] := #C_Dist2;
	        ELSE
	            #FramePos[#FrameNo] := #C_Dist3;
	        END_CASE;
	        #NewGrant := 0;
	    END_IF;
	END_FOR;
	END_REGION

	REGION Motors: an infeed waits at its eye until it is its turn
	#O_M1_Run := #Running AND (NOT #I_B1 OR ((#Grant = 1) AND NOT #Gone));
	#O_M2_Run := #Running;
	#O_M3_Run := #Running AND (NOT #I_B3 OR ((#Grant = 2) AND NOT #Gone));
	#O_M4_Run := #Running AND (NOT #I_B4 OR ((#Grant = 3) AND NOT #Gone));
	#O_M1_Speed := 0.6;
	#O_M2_Speed := 0.6;
	#O_M3_Speed := 0.6;
	#O_M4_Speed := 0.6;
	#O_Lamp_Run := #Running;
	END_REGION
END_FUNCTION_BLOCK`;

export const MERGE_FILE = {
  version: 1,
  name: 'merge',
  layout: {
    parts: [{ type: 'straight', length: 2.4, speed: 0.6 }, { type: 'straight', length: 5, speed: 0.6 }],
    eyes: [{ part: 0, at: 1.6 }, { part: 1, at: 3.4 }],
    branches: [
      { part: 1, at: 1.5, angle: 45, side: 'left', length: 2.8, speed: 0.6, every: 9, gap: 1, colour: 'red', eyes: [{ at: 1.25 }] },
      { part: 1, at: 2.8, angle: 45, side: 'right', length: 2.8, speed: 0.6, every: 11, gap: 1, colour: 'blue', eyes: [{ at: 1.25 }] },
    ],
    end: 'exit',
    // never two boxes touching: each one has left its own belt before the next reaches the eye
    supply: { every: 7, gap: 1, colour: 'yellow' },
  },
  panel: [],
  // the memory frames: pos = pulses until the front of the box reaches "zero" (a place on the
  // line), from = its infeed (0 empty). White: main line, red and blue: the two branches
  frames: {
    pos: 'FramePos', from: 'FrameFrom', encoder: 'Enc2', zero: { part: 1, at: 3.4 }, size: 0.6,
    colours: ['#ffffff', '#ff4d40', '#2f8cff'],
  },
  program: MERGE_PROGRAM.split('\n'),
};

export const SAMPLE_FILES = { merge: MERGE_FILE, sort: SORT_FILE };

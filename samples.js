// The sample made from parts: sorting by destination.
// It is a line in the JSON format of a user's layout file (line_file.js), written straight into
// the page: the line and its program in SCL. The page reads it exactly like a user's JSON; it is not
// offered for download. The program was written for this sample. No screen code.

// ----- sorting: the reader reads where a box wants to go; red turns off left, blue turns off right
// ----- (the boxes have the colour of the rails of their way), yellow goes straight on

const SORT_PROGRAM = `FUNCTION_BLOCK "FB_Sample_Sort"
{ S7_Optimized_Access := 'TRUE' }
VERSION : 1.1
//============================================================
// Sample: sort by destination. 2 = left at D1, 3 = right at D2, other = straight.
// Two queues carry each destination from the reader to its switch.
// A switch changes only when the next box reaches its eye.
//============================================================
   VAR_INPUT
      I_Start : Bool;   // Start button
      I_Stop : Bool;   // Stop button
      I_Rd1 : Bool;   // Box at reader
      I_Rd1_Id : DInt;   // Box number read
      I_Rd1_Dest : DInt;   // Destination read
      I_D1_At : Bool;   // Box before first parting
      I_D1_Count : DInt;   // Passed first parting
      I_D2_At : Bool;   // Box before second parting
      I_D2_Count : DInt;   // Passed second parting
   END_VAR

   VAR_OUTPUT
      O_M1_Run : Bool;   // Belt 1 motor
      O_M2_Run : Bool;   // Belt 2 motor
      O_M3_Run : Bool;   // Left way motor
      O_M4_Run : Bool;   // Right way motor
      O_M1_Speed : Real;   // Belt 1 speed
      O_M2_Speed : Real;   // Belt 2 speed
      O_M3_Speed : Real;   // Left way speed
      O_M4_Speed : Real;   // Right way speed
      O_D1 : Bool;   // First switch left
      O_D2 : Bool;   // Second switch right
      O_Lamp_Run : Bool;   // Run lamp
   END_VAR

   VAR
      Running : Bool := TRUE;   // Line is on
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

	REGION Motors
	#O_M1_Run := #Running;
	#O_M2_Run := #Running;
	#O_M3_Run := #Running;
	#O_M4_Run := #Running;
	#O_M1_Speed := 0.5;
	#O_M2_Speed := 0.5;
	#O_M3_Speed := 0.5;
	#O_M4_Speed := 0.5;
	#O_Lamp_Run := #Running;
	END_REGION
END_FUNCTION_BLOCK`;

export const SORT_FILE = {
  version: 1,
  name: 'sort',
  layout: {
    parts: [{ type: 'straight', length: 5, speed: 0.5 }, { type: 'straight', length: 5, speed: 0.5 }],
    eyes: [],
    readers: [{ part: 0, at: 1.1 }],
    branches: [],
    diverts: [
      { part: 0, at: 3.9, angle: 45, side: 'left', length: 2.6, speed: 0.5, end: 'exit', eyes: [], readers: [] },
      { part: 1, at: 2.4, angle: 45, side: 'right', length: 2.6, speed: 0.5, end: 'exit', eyes: [], readers: [] },
    ],
    end: 'exit',
    supply: {
      every: 2.2,
      gap: 0.4,    // never two boxes touching, so each one is seen by itself at a switch eye
      dest: [2, 1, 3, 1, 2, 3, 1, 3, 2],
      colour: ['red', 'yellow', 'blue', 'yellow', 'red', 'blue', 'yellow', 'blue', 'red'],
    },
  },
  panel: [],
  program: SORT_PROGRAM.split('\n'),
};

export const SAMPLE_FILES = { sort: SORT_FILE };

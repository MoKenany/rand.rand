#include <Wire.h>
#include <Adafruit_SSD1306.h>
#include <Adafruit_MPU6050.h>

Adafruit_SSD1306 display(128, 64, &Wire, -1);
Adafruit_MPU6050 mpu;

int buzzerPin = 23;
int buttonPin = 4;

bool fall = false;
int clicks = 0;
unsigned long lastClick = 0;
unsigned long lastPrint = 0;

void showText(String text) {
  display.clearDisplay();
  display.setTextSize(3);
  display.setTextColor(WHITE);
  display.setCursor(10, 20);
  display.print(text);
  display.display();
}

// returns total acceleration in g
float getAcc() {
  sensors_event_t a, g, t;
  mpu.getEvent(&a, &g, &t);
  return sqrt(a.acceleration.x * a.acceleration.x +
              a.acceleration.y * a.acceleration.y +
              a.acceleration.z * a.acceleration.z) / 9.81;
}

void setup() {
  Serial.begin(115200);
  pinMode(buzzerPin, OUTPUT);
  pinMode(buttonPin, INPUT_PULLUP);

  Wire.begin(21, 22);     // OLED
  Wire1.begin(18, 19);    // MPU6050

  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  mpu.begin(0x68, &Wire1);

  showText("Normal");
  Serial.println("System started");
}

void loop() {
  float acc = getAcc();

  // Print sensor reading and state every 0.5 s
  if (millis() - lastPrint > 500) {
    lastPrint = millis();
    Serial.print("Acc: ");
    Serial.print(acc);
    Serial.print(" g | State: ");
    if (fall) Serial.println("Fall");
    else      Serial.println("Normal");
  }

  // 1) Sensor: strong hit, then stillness = fall
  if (acc > 2.5 && fall == false) {
    Serial.println("Strong hit detected, checking...");
    delay(1000);                          // wait 1 second after the hit
    float after = getAcc();
    Serial.print("Acc after 1 s: ");
    Serial.println(after);
    if (after > 0.8 && after < 1.2) {     // device is still (about 1g)
      fall = true;
      showText("Fall");
      Serial.println(">>> AUTO FALL detected");
    } else {
      Serial.println("Device still moving, not a fall");
    }
  }

  // 2) Button: count presses
  if (digitalRead(buttonPin) == LOW) {
    clicks = clicks + 1;
    lastClick = millis();
    Serial.print("Button press #");
    Serial.println(clicks);
    delay(200);                           // debounce
  }

  // 3) 0.6 s after the last press, decide
  if (clicks > 0 && millis() - lastClick > 600) {
    if (clicks == 2) {
      fall = true;                        // 2 presses: manual fall
      showText("Fall");
      Serial.println(">>> MANUAL FALL (2 presses)");
    }
    else if (clicks >= 3) {
      fall = false;                       // 3 presses: stop alarm
      showText("Normal");
      Serial.println(">>> ALARM STOPPED (3 presses)");
    }
    else {
      Serial.println("Single press, ignored");
    }
    clicks = 0;
  }

  // 4) Buzzer
  if (fall) tone(buzzerPin, 2000);
  else      noTone(buzzerPin);
}

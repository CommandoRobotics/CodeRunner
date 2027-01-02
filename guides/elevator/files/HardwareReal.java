package frc.robot.subsystems.{{package}};

import static frc.robot.subsystems.{{package}}.{{Class}}Constants.*;

import com.revrobotics.PersistMode;
import com.revrobotics.ResetMode;
import com.revrobotics.spark.{{Spark}};
import com.revrobotics.spark.SparkLowLevel.MotorType;
//? bottom=switch
import com.revrobotics.spark.config.LimitSwitchConfig.Behavior;
import com.revrobotics.spark.config.LimitSwitchConfig.Type;
//? end
import com.revrobotics.spark.config.{{Spark}}Config;

/** The real {{title}}: {{motorCount}} {{motorName}} on {{sparkName}}. */
public class {{Class}}HardwareReal implements {{Class}}Hardware {
  private final {{Spark}} m_motor = new {{Spark}}(kMotorCanId, MotorType.{{motorType}});
//? motors=two
  private final {{Spark}} m_secondMotor = new {{Spark}}(kSecondMotorCanId, MotorType.{{motorType}});
//? end
//? bottom=switch
  private double m_volts = 0.0;
//? end

  public {{Class}}HardwareReal() {
    {{Spark}}Config config = new {{Spark}}Config();

    // GUIDE: inverted
    // If the real elevator moves down when it should move up, change false to true.
    config.inverted(false);

    // GUIDE: apply-current-limit
    // config.smartCurrentLimit(kCurrentLimitAmps);

    // GUIDE: brake-mode

    // GUIDE: soft-limits
    config.softLimit.forwardSoftLimit(kMaxHeightInches).forwardSoftLimitEnabled(true);
//? bottom=switch

    // GUIDE: bottom-switch
    // The switch connects its two wires when it's pressed, which is called normally open.
    config.limitSwitch.reverseLimitSwitchType(Type.kNormallyOpen);
//? end

    // Makes the motor's own encoder report inches instead of motor turns.
//? motor=core-hex
    config.encoder.countsPerRevolution(288);
//? end
    config.encoder.positionConversionFactor(kInchesPerMotorTurn);
    config.encoder.velocityConversionFactor(kInchesPerMotorTurn / 60.0);

    m_motor.configure(config, ResetMode.kResetSafeParameters, PersistMode.kPersistParameters);
//? bottom=start
    // The elevator always starts at the bottom, so that's 0.
    m_motor.getEncoder().setPosition(0.0);
//? end
//? motors=two

    // The second motor copies whatever the first one does.
    {{Spark}}Config secondConfig = new {{Spark}}Config();
    secondConfig.apply(config);
    secondConfig.softLimit.forwardSoftLimitEnabled(false).reverseSoftLimitEnabled(false);
//? bottom=switch
    secondConfig.limitSwitch.reverseLimitSwitchTriggerBehavior(Behavior.kKeepMovingMotor);
//? end
    secondConfig.follow(m_motor, kSecondMotorOpposed);
    m_secondMotor.configure(
        secondConfig, ResetMode.kResetSafeParameters, PersistMode.kPersistParameters);
//? end
  }

  @Override
  public void update({{Class}}Readings readings) {
//? bottom=switch
    readings.atBottom = m_motor.getReverseLimitSwitch().isPressed();
    // Touching the switch means the height is 0. Never while moving up, so that a switch that's
    // stuck can't hide how high the carriage really is.
    if (readings.atBottom
        && m_volts <= 0.0
        && Math.abs(m_motor.getEncoder().getPosition()) > 0.05) {
      m_motor.getEncoder().setPosition(0.0);
    }
//? end
    readings.heightInches = m_motor.getEncoder().getPosition();
    readings.speedInchesPerSec = m_motor.getEncoder().getVelocity();
    readings.currentAmps = m_motor.getOutputCurrent();
  }

  @Override
  public void setVoltage(double volts) {
//? bottom=switch
    m_volts = volts;
//? end
    m_motor.setVoltage(volts);
  }
}

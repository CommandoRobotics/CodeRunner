package frc.robot.subsystems.{{package}};

import static frc.robot.subsystems.{{package}}.{{Class}}Constants.*;

import com.revrobotics.PersistMode;
import com.revrobotics.ResetMode;
import com.revrobotics.spark.{{Spark}};
import com.revrobotics.spark.SparkLowLevel.MotorType;
//? encoder=absolute
import com.revrobotics.spark.config.AbsoluteEncoderConfig;
//? end
import com.revrobotics.spark.config.{{Spark}}Config;
//? encoder=absolute
import edu.wpi.first.math.MathUtil;
import edu.wpi.first.wpilibj.DriverStation;
//? end

/** The real {{title}}: {{motorCount}} {{motorName}} on {{sparkName}}. */
public class {{Class}}HardwareReal implements {{Class}}Hardware {
  private final {{Spark}} m_motor = new {{Spark}}(kMotorCanId, MotorType.{{motorType}});
//? motors=two
  private final {{Spark}} m_secondMotor = new {{Spark}}(kSecondMotorCanId, MotorType.{{motorType}});
//? end

  public {{Class}}HardwareReal() {
    {{Spark}}Config config = new {{Spark}}Config();

    // GUIDE: inverted
    // If the real arm moves down when it should move up, change false to true.
    config.inverted(false);

    // GUIDE: apply-current-limit
    // config.smartCurrentLimit(kCurrentLimitAmps);

    // GUIDE: brake-mode

    // GUIDE: soft-limits
    config.softLimit.forwardSoftLimit(kMaxAngleDeg).forwardSoftLimitEnabled(true);

    // Makes the motor's own encoder report the arm's angle instead of motor turns.
//? motor=core-hex
    config.encoder.countsPerRevolution(288);
//? end
    config.encoder.positionConversionFactor(360.0 / kGearRatio);
    config.encoder.velocityConversionFactor(360.0 / kGearRatio / 60.0);
//? encoder=absolute

    // The encoder on the arm's pivot, which still knows the angle after being switched off.
//? controller=max
    config.absoluteEncoder.setSparkMaxDataPortConfig();
//? end
    config.absoluteEncoder.apply(AbsoluteEncoderConfig.Presets.REV_ThroughBoreEncoder);
    config.absoluteEncoder.inverted(kEncoderInverted);
    config.absoluteEncoder.positionConversionFactor(360.0);
    config.absoluteEncoder.velocityConversionFactor(360.0 / 60.0);
//? end

    m_motor.configure(config, ResetMode.kResetSafeParameters, PersistMode.kPersistParameters);
//? encoder=none
    m_motor.getEncoder().setPosition(kStartAngleDeg);
//? end
//? motors=two

    // The second motor copies whatever the first one does.
    {{Spark}}Config secondConfig = new {{Spark}}Config();
    secondConfig.apply(config);
    secondConfig.softLimit.forwardSoftLimitEnabled(false).reverseSoftLimitEnabled(false);
    secondConfig.follow(m_motor, kSecondMotorOpposed);
    m_secondMotor.configure(
        secondConfig, ResetMode.kResetSafeParameters, PersistMode.kPersistParameters);
//? end
  }
//? encoder=absolute

  @Override
  public void update() {
    // The motor controller uses the motor's own encoder for its angle limits. Keep it matched to
    // the one on the pivot, but only while the arm isn't being driven.
    if (DriverStation.isDisabled()
        && Math.abs(m_motor.getEncoder().getPosition() - getAngleDeg()) > 0.5) {
      m_motor.getEncoder().setPosition(getAngleDeg());
    }
  }
//? end

  @Override
  public void setVoltage(double volts) {
    m_motor.setVoltage(volts);
  }

  @Override
  public double getAngleDeg() {
//? encoder=absolute
    // Counts from -90 (straight down) around to 270, so the number never jumps mid-swing.
    return MathUtil.inputModulus(getRawEncoderDeg() - kEncoderOffsetDeg, -90.0, 270.0);
//? end
//? encoder=none
    return m_motor.getEncoder().getPosition();
//? end
  }

  @Override
  public double getSpeedDegPerSec() {
    return m_motor.getEncoder().getVelocity();
  }

  @Override
  public double getCurrentAmps() {
    return m_motor.getOutputCurrent();
  }
//? encoder=absolute

  @Override
  public double getRawEncoderDeg() {
    return m_motor.getAbsoluteEncoder().getPosition();
  }
//? end
}

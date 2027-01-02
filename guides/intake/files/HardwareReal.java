package frc.robot.subsystems.{{package}};

import static frc.robot.subsystems.{{package}}.{{Class}}Constants.*;

import com.revrobotics.PersistMode;
import com.revrobotics.ResetMode;
//? spark=flex
import com.revrobotics.spark.SparkFlex;
//? end
//? spark=max
//? armcontroller=flex
import com.revrobotics.spark.SparkFlex;
//? end
//? end
import com.revrobotics.spark.SparkLowLevel.MotorType;
//? spark=max
import com.revrobotics.spark.SparkMax;
//? end
//? spark=flex
//? armcontroller=max
import com.revrobotics.spark.SparkMax;
//? end
//? end
//? encoder=absolute
import com.revrobotics.spark.config.AbsoluteEncoderConfig;
//? end
//? spark=flex
import com.revrobotics.spark.config.SparkFlexConfig;
//? end
//? spark=max
//? armcontroller=flex
import com.revrobotics.spark.config.SparkFlexConfig;
//? end
import com.revrobotics.spark.config.SparkMaxConfig;
//? end
//? spark=flex
//? armcontroller=max
import com.revrobotics.spark.config.SparkMaxConfig;
//? end
//? end
//? encoder=absolute
import edu.wpi.first.math.MathUtil;
//? end
import edu.wpi.first.wpilibj.DigitalInput;
//? encoder=absolute
import edu.wpi.first.wpilibj.DriverStation;
//? end

/** The real {{title}}: {{motorCount}} {{motorName}} on {{sparkName}} for the rollers. */
public class {{Class}}HardwareReal implements {{Class}}Hardware {
  private final {{Spark}} m_roller = new {{Spark}}(kRollerCanId, MotorType.{{motorType}});
//? motors=two
  private final {{Spark}} m_secondRoller =
      new {{Spark}}(kSecondRollerCanId, MotorType.{{motorType}});
//? end
  private final DigitalInput m_beamBreak = new DigitalInput(kBeamBreakDigitalPort);
//? deploy=arm
  private final {{ArmSpark}} m_arm = new {{ArmSpark}}(kArmCanId, MotorType.{{armMotorType}});
//? end

  public {{Class}}HardwareReal() {
    {{Spark}}Config rollerConfig = new {{Spark}}Config();

    // GUIDE: roller-inverted
    // If the real rollers push out when they should pull in, change false to true.
    rollerConfig.inverted(false);

    // GUIDE: apply-current-limit
    // rollerConfig.smartCurrentLimit(kRollerCurrentLimitAmps);

    // GUIDE: brake-mode

    m_roller.configure(
        rollerConfig, ResetMode.kResetSafeParameters, PersistMode.kPersistParameters);
//? motors=two

    // The second motor copies whatever the first one does.
    {{Spark}}Config secondConfig = new {{Spark}}Config();
    secondConfig.apply(rollerConfig);
    secondConfig.follow(m_roller, kSecondRollerOpposed);
    m_secondRoller.configure(
        secondConfig, ResetMode.kResetSafeParameters, PersistMode.kPersistParameters);
//? end
//? deploy=arm

    {{ArmSpark}}Config armConfig = new {{ArmSpark}}Config();

    // GUIDE: arm-inverted
    // If the real intake swings down when it should swing up, change false to true.
    armConfig.inverted(false);

    // GUIDE: arm-protection

    // GUIDE: arm-soft-limits
    armConfig.softLimit.forwardSoftLimit(kStowedAngleDeg).forwardSoftLimitEnabled(true);

    // Makes the motor's own encoder report the intake's angle instead of motor turns.
//? armmotor=core-hex
    armConfig.encoder.countsPerRevolution(288);
//? end
    armConfig.encoder.positionConversionFactor(360.0 / kArmGearRatio);
    armConfig.encoder.velocityConversionFactor(360.0 / kArmGearRatio / 60.0);
//? encoder=absolute

    // The encoder on the intake's pivot, which still knows the angle after being switched off.
//? armcontroller=max
    armConfig.absoluteEncoder.setSparkMaxDataPortConfig();
//? end
    armConfig.absoluteEncoder.apply(AbsoluteEncoderConfig.Presets.REV_ThroughBoreEncoder);
    armConfig.absoluteEncoder.inverted(kEncoderInverted);
    armConfig.absoluteEncoder.positionConversionFactor(360.0);
    armConfig.absoluteEncoder.velocityConversionFactor(360.0 / 60.0);
//? end

    m_arm.configure(armConfig, ResetMode.kResetSafeParameters, PersistMode.kPersistParameters);
//? encoder=none
    // The intake always starts folded up.
    m_arm.getEncoder().setPosition(kStowedAngleDeg);
//? end
//? end
  }

  @Override
  public void update({{Class}}Readings readings) {
    // The sensor says true while it can see its light, so blocked is the opposite.
    readings.beamBlocked = !m_beamBreak.get();
    readings.rollerCurrentAmps = m_roller.getOutputCurrent();
//? encoder=absolute
    readings.rawEncoderDeg = m_arm.getAbsoluteEncoder().getPosition();
    // Counts from -90 (straight down) around to 270, so the number never jumps mid-swing.
    readings.angleDeg =
        MathUtil.inputModulus(readings.rawEncoderDeg - kEncoderOffsetDeg, -90.0, 270.0);
//? end
//? encoder=none
    readings.angleDeg = m_arm.getEncoder().getPosition();
//? end
//? deploy=arm
    readings.speedDegPerSec = m_arm.getEncoder().getVelocity();
    readings.armCurrentAmps = m_arm.getOutputCurrent();
//? end
//? encoder=absolute

    // The motor controller uses the motor's own encoder for its angle limits. Keep it matched to
    // the one on the pivot, but only while the intake isn't being driven.
    if (DriverStation.isDisabled()
        && Math.abs(m_arm.getEncoder().getPosition() - readings.angleDeg) > 0.5) {
      m_arm.getEncoder().setPosition(readings.angleDeg);
    }
//? end
  }

  @Override
  public void setRollerVoltage(double volts) {
    m_roller.setVoltage(volts);
  }
//? deploy=arm

  @Override
  public void setArmVoltage(double volts) {
    m_arm.setVoltage(volts);
  }
//? end
}

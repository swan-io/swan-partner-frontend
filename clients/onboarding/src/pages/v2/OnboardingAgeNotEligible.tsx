import { Option } from "@bloodyowl/boxed";
import { BorderedIcon } from "@swan-io/lake/src/components/BorderedIcon";
import { Box } from "@swan-io/lake/src/components/Box";
import { LakeHeading } from "@swan-io/lake/src/components/LakeHeading";
import { LakeText } from "@swan-io/lake/src/components/LakeText";
import { Space } from "@swan-io/lake/src/components/Space";
import { colors } from "@swan-io/lake/src/constants/design";
import { StyleSheet } from "react-native";
import logoSwan from "../../assets/imgs/logo-swan.svg";
import { OnboardingHeader } from "../../components/OnboardingHeader";
import { t } from "../../utils/i18n";

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingVertical: 40,
  },
  text: {
    maxWidth: 480,
  },
});

type Props = {
  projectName: string;
  projectLogo?: string | null;
  minimumAge?: string;
};

export const OnboardingAgeNotEligible = ({ projectName, projectLogo, minimumAge }: Props) => {
  const age = Option.fromNullable(minimumAge)
    .map(Number)
    .filter(value => Number.isInteger(value) && value > 0);

  return (
    <Box grow={1}>
      <OnboardingHeader projectName={projectName} projectLogo={projectLogo ?? logoSwan} />

      <Box alignItems="center" justifyContent="center" style={styles.content}>
        <BorderedIcon color="shakespear" name="info-regular" size={100} padding={24} />
        <Space height={24} />

        <LakeHeading level={1} variant="h3" align="center">
          {t("ageNotEligible.title")}
        </LakeHeading>

        {age.match({
          Some: minimumAge => (
            <>
              <Space height={8} />

              <LakeText align="center" color={colors.gray[500]} style={styles.text}>
                {t("ageNotEligible.description", { minimumAge })}
              </LakeText>
            </>
          ),
          None: () => null,
        })}
      </Box>
    </Box>
  );
};

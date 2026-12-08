import {
  Button,
  Card,
  Form,
  Input,
  Space,
  message,
  Radio,
  Typography,
} from "antd";
import "./style.css";
import { useEffect, useState } from "react";
import { useLanguage } from "../../libs/appStore";
import darkLogo from "../../assets/dark-logo.png";
import lightLogo from "../../assets/light-logo.png";
import { send } from "../../control/renderer";
import background from "../../assets/login.svg";
import { apiCall } from "../../libs/api";
import { useTranslation } from "react-i18next";
import i18n from "../../i18n";
import { URL } from "../../libs/api";
import { useAppTheme } from "../../hooks/useAppThem";
import PhoneInput from "react-phone-input-2";
import "react-phone-input-2/lib/style.css";
// import { useNavigate } from "react-router-dom";

const LoginScreen = () => {
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [UUID, setUUID] = useState(null);
  const [isForm, setIsForm] = useState(false);
  const { appColors, appTheme } = useAppTheme();
  const { lang, setLang } = useLanguage();
  const [form] = Form.useForm();
  const { t } = useTranslation();
  const [disable, setDisable] = useState(false);
  const [selectedCountry, setSelectedCountry] = useState("iq");
  // const navigate = useNavigate();

  const getPhoneValidation = (countryCode) => {
    try {
      const { getExampleNumber, getCountryCallingCode } = require('libphonenumber-js');
      const examples = require('libphonenumber-js/examples.mobile.json');
      
      const exampleNumber = getExampleNumber(countryCode.toUpperCase(), examples);
      
      if (exampleNumber) {
        const nationalNumber = exampleNumber.nationalNumber;
        const numberLength = nationalNumber.length;
        
        const pattern = new RegExp(`^\\d{${numberLength}}$`);
        
        const firstTwoDigits = nationalNumber.substring(0, 2);
        const remainingLength = numberLength - 2;
        const maskedPlaceholder = firstTwoDigits + '*'.repeat(remainingLength);
        
        return {
          pattern: pattern,
          placeholder: maskedPlaceholder,
          message: `Invalid ${countryCode.toUpperCase()} phone number (${numberLength} digits required)`,
          length: numberLength,
          example: nationalNumber
        };
      }
    } catch (error) {
      console.warn(`No phone validation data for country: ${countryCode}`, error);
    }
    
    return {
      pattern: /^07\d{9}$/,
      placeholder: "07*********",
      message: t("InvalidPhoneNumber"),
      length: 11
    };
  };

  const getUUID = () => {
    send({ query: "getUUID" }).then((resp) => {
      setUUID(resp.UUID);
    });
  };

  useEffect(() => {
    setTimeout(() => {
      getUUID();
    }, 500);
  }, []);

  useEffect(() => {
    // Add theme class to body for CSS targeting
    if (appTheme === "dark") {
      document.body.classList.add("dark-theme");
    } else {
      document.body.classList.remove("dark-theme");
    }
    return () => {
      document.body.classList.remove("dark-theme");
    };
  }, [appTheme]);

  useEffect(() => {
    const fetchData = async () => {
      try {
        setDisable(true);
        const resp = await fetch(`${URL}`);

        if (resp.ok) {
          setDisable(false);
        } else {
          throw new Error("Request failed");
        }
      } catch (e) {
        setDisable(false);
      }
    };

    fetchData();
  }, []);

  const getPlatform = () => {
    const { userAgent } = navigator;
    if (userAgent.includes("Win")) return "Windows";
    if (userAgent.includes("Mac")) return "MacOS";
    if (userAgent.includes("Linux")) return "Linux";
    return "Unknown";
  };

  const getCountryCode = (countryCode) => {
    try {
      const { getCountryCallingCode } = require('libphonenumber-js');
      return getCountryCallingCode(countryCode.toUpperCase());
    } catch (error) {
      console.warn(`Could not get calling code for country: ${countryCode}`);
      return "964"; // Default to Iraq
    }
  };

  const login = async (values) => {
    setLoading(true);
    try {
      const resp = await apiCall({
        method: "POST",
        pathname: "/app/login",
        isFormData: false,
        data: {
          phone: values?.phone,
          code: getCountryCode(selectedCountry),
          device: UUID,
        },
      });

      if (resp.ok) {
        localStorage.setItem("verification_phone", values.phone);
        window.location.reload();
      } else {
        const jsonResp = await resp.json();
        message.error(jsonResp.error);
      }
    } catch (error) {
      message.error(t("UnexpectedError"));
    } finally {
      setLoading(false);
    }
  };

  const register = async () => {
    if (!UUID) {
      message.error(t("Error"));
      return;
    }

    setLoading(true);

    try {
      const formData = form.getFieldsValue();
      const resp = await apiCall({
        method: "POST",
        pathname: "/app/register",
        data: {
          name: formData.name,
          username: formData.username,
          password: formData.password,
          labName: formData.labName,
          phone: formData.phone,
          code: getCountryCode(selectedCountry),
          email: formData.email,
          address: formData.address,
          device: UUID,
          platform: getPlatform(),
        },
      });

      if (resp.ok) {
        const data = await resp.json();

        if (data.success) {
          message.success(t("RegisterSuccessfully"));
          setPhone(formData.phone);
          setIsForm(false);
        } else {
          throw new Error(data.message || "Registration failed");
        }
      } else {
        const errorData = await resp.json();
        throw new Error(errorData.message || t("RegistrationFailed"));
      }
    } catch (error) {
      message.error(error.message);
    } finally {
      setLoading(false);
    }
  };

  const handleLang = (val) => {
    const newLanguage = val.target.value;
    i18n.changeLanguage(newLanguage);
    setLang(newLanguage);
    document.documentElement.dir = newLanguage === "en" ? "ltr" : "rtl";
  };

  return (
    <div
      className="h-screen flex items-center justify-center bg-gradient-to-r from-violet-600 to-[#ff0000]"
      style={{
        backgroundImage: `linear-gradient(to bottom, rgba(18, 6, 48, 0.35) 0%, rgba(18, 6, 48, 0.12) 45%, rgba(18, 6, 48, 0) 100%), url(${background})`,
        backgroundRepeat: "no-repeat",
        backgroundSize: "cover",
        backgroundPosition: "center",
      }}
    >
      {isForm ? (
        <Card
          className="w-[400px]"
          // title={<BackIcon className="cursor-pointer" onClose={handleClose} />}
        >
          <Form
            form={form}
            onFinish={register}
            layout="vertical"
            autoComplete="off"
          >
            <Form.Item
              label={t("FullName")}
              name="name"
              className="h-16 mb-7"
              rules={[
                {
                  required: true,
                  message: t("PleaseInputyourName"),
                },
              ]}
            >
              <Input placeholder={t("AliSalim")} className=" h-[40px] mt-0.5" />
            </Form.Item>
            {/* <Form.Item
              label={t("UserName")}
              name="username"
              className="h-16 mb-7"
              rules={[
                {
                  required: true,
                  message: t("PleaseInputyourUserName"),
                },
              ]}
            >
              <Input
                placeholder={t("UserExample")}
                className=" h-[40px] mt-0.5"
              />
            </Form.Item> */}
            {/* <Form.Item
              label={t("Password")}
              name="password"
              className="h-16 mb-7"
              rules={[
                {
                  required: true,
                  message: t("PleaseInputyourPassword"),
                },
                {
                  min: 6,
                  message: t("passwordleastcharacters"),
                },
              ]}
            >
              <Input.Password
                placeholder={t("writeyourpassword")}
                className="h-[40px] mt-0.5"
              />
            </Form.Item> */}
            <Form.Item
              label={t("LabName")}
              name="labName"
              className="h-16 mb-7"
              rules={[
                {
                  required: true,
                  message: t("PleaseInputYourLabName"),
                },
              ]}
            >
              <Input
                placeholder={t("labNameexample")}
                className=" h-[40px] p-2"
              />
            </Form.Item>

            <Form.Item
              label={t("PhoneNumber")}
              name="phone"
              className="h-16 mb-7"
              rules={[
                {
                  required: true,
                  message: t("PleaseInputYourPhone"),
                },
                {
                  pattern: getPhoneValidation(selectedCountry).pattern,
                  message: getPhoneValidation(selectedCountry).message,
                },
              ]}
            >
              <div className="flex items-center gap-1 w-full phone-input-container">
                <PhoneInput
                  country={selectedCountry}
                  inputStyle={{ display: 'none' }}
                  buttonStyle={{ 
                    backgroundColor: 'white',
                    borderRadius: '8px',
                    border: '1px solid #d9d9d9'
                  }}
                  className="h-10 text-center w-[50px]"
                  onChange={(value, country) => {
                    setSelectedCountry(country.countryCode);
                    form.setFieldsValue({ phone: '' });
                  }}
                />
                <Input
                  placeholder={getPhoneValidation(selectedCountry).placeholder}
                  className="h-[40px] p-2 text-center text-[18px]"
                  dir="ltr"
                  style={{ direction: "ltr" }}
                />
              </div>
            </Form.Item>

            <Form.Item
              label={t("Email")}
              name="email"
              className="h-16 mb-7"
              rules={[
                {
                  required: false,
                },
                {
                  type: 'email',
                  message: t("InvalidEmailFormat"),
                },
              ]}
            >
              <Input
                type="email"
                placeholder="example@gmail.com"
                className=" h-[40px] p-2"
              />
            </Form.Item>
            <Form.Item
              label={t("Address")}
              name="address"
              className="h-16 mb-7"
            >
              <Input placeholder="Iraq - Baghdad" className=" h-[40px] p-2" />
            </Form.Item>
            <Space>
              <Button
                loading={loading}
                disabled={disable}
                type="primary"
                htmlType="submit"
              >
                {t("Continue")}
              </Button>
              <Button htmlType="button" onClick={() => setIsForm(false)}>
                {t("Back")}
              </Button>
            </Space>
          </Form>
        </Card>
      ) : (
        <Card
          className=" -mt-[80px]"
          styles={{
            header: {
              padding: 0,
              overflow: "hidden",
            },
            body: {
              padding: 32,
            },
          }}
        >
          <Space direction="vertical" size={32} className="w-96 h-full">
            <div className="w-full flex flex-col items-center">
              <img
                src={appTheme === "dark" ? darkLogo : lightLogo}
                className="w-[100px] mb-[20px]"
                alt="Dr.Lab"
              />

              <div className="w-full handletext">
                <h1 className="">{t("Inputs")}</h1>
              </div>
            </div>

            <div className="flex flex-col handleInputs">
              <Form
                form={form}
                onFinish={login}
                initialValues={{
                  phone,
                }}
                layout="vertical"
                autoComplete="off"
              >
                <Form.Item
                  //label={t("PhoneNumber")}
                  name="phone"
                  className=" !text-center"
                  rules={[
                    {
                      required: true,
                      message: t("PleaseInputYourPhone"),
                    },
                    {
                      pattern: getPhoneValidation(selectedCountry).pattern,
                      message: getPhoneValidation(selectedCountry).message,
                    },
                  ]}
                >
                  <div className="flex items-center gap-1 w-full phone-input-container">
                  <PhoneInput
                    country={selectedCountry}
                    inputStyle={{ display: 'none' }}
                    buttonStyle={{ 
                      backgroundColor: 'white',
                      borderRadius: '8px',
                      border: '1px solid #d9d9d9'
                    }}
                    className="h-12 w-[50px]"
                    onChange={(value, country) => {
                      setSelectedCountry(country.countryCode);
                      form.setFieldsValue({ phone: '' });
                    }}
                  />
                  <Input
                    placeholder={getPhoneValidation(selectedCountry).placeholder}
                    className=" h-[50px] p-2 text-center text-[18px]"
                    dir="ltr"
                    style={{ direction: "ltr" }}
                  />
                  </div>
                </Form.Item>
                <Button
                  //disabled={!phone || disable}
                  loading={loading}
                  type="primary"
                  block
                  className="h-12"
                  htmlType="submit"
                >
                  {t("Login")}
                </Button>
              </Form>

              <div className="h-full flex flex-col gap-4 handleOr">
                <div className="w-full border-[0.5px] relative">
                  <p
                    className="absolute -top-0.5 left-1/2 transform -translate-x-1/2 -translate-y-1/2  p-1 font-semibold text-base text-[#0000009d]"
                    style={{ background: appColors?.bgColor }}
                  >
                    <Typography.Text>{t("or")}</Typography.Text>
                  </p>
                </div>
                <Typography.Text
                  className="text-center text-base font-semibold leading-[29.05px]"
                  onClick={() => setIsForm(true)}
                >
                  {t("Orclickhereto")}
                  <a className="hover:cursor-pointer hover:text-[#0442ff] inter font-bold">
                    {t("register")}
                  </a>
                </Typography.Text>

                <div className="text-center mt-4">
                  <Radio.Group
                    size="small"
                    defaultValue={lang}
                    onChange={handleLang}
                  >
                    <Radio.Button value="ar">عربي</Radio.Button>
                    {/* <Radio.Button value="ku">کوردی</Radio.Button> */}
                    <Radio.Button value="en">English</Radio.Button>
                  </Radio.Group>
                </div>
              </div>
            </div>
          </Space>
        </Card>
      )}
    </div>
  );
};

export default LoginScreen;
